create table public.notification_policy (
  id boolean primary key default true check (id),
  in_app_events text[] not null,
  email_events text[] not null default '{}',
  allow_envelope_choices boolean not null default false
);

insert into public.notification_policy (in_app_events) values
  ('{invitation,link_opened,document_viewed,signed,declined,completed,expired,email_failed,reminder,email_verified}');

create table public.notification_preferences (
  user_id text primary key references public."user"(id) on delete cascade,
  in_app boolean not null,
  email boolean not null
);

alter table public.envelopes add column notification_events text[];

create table public.notifications (
  audit_event_id text primary key references public.audit_events(id) on delete cascade,
  user_id text not null references public."user"(id) on delete cascade,
  envelope_id text not null references public.envelopes(id) on delete cascade,
  event text not null,
  created_at bigint not null,
  read_at timestamptz
);

create index notifications_history on public.notifications
  (user_id, created_at desc, audit_event_id desc);
create index notifications_unread on public.notifications (user_id) where read_at is null;

create table public.notification_deliveries (
  audit_event_id text primary key references public.audit_events(id) on delete cascade,
  user_id text not null references public."user"(id) on delete cascade,
  envelope_id text not null references public.envelopes(id) on delete cascade,
  event text not null,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'skipped')),
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  due_at timestamptz not null default now(),
  lease_id uuid,
  recipient_email text not null,
  provider_message_id text
);

create index notification_deliveries_due on public.notification_deliveries (due_at)
  where status = 'pending';
create index audit_email_message_id on public.audit_events ((metadata->>'messageId'))
  where event = 'email_sent';

create table public.notification_provider_events (
  id text primary key,
  audit_event_id text not null references public.audit_events(id) on delete cascade,
  event text not null,
  unique (audit_event_id, event)
);

alter table public.audit_events drop constraint audit_events_event_check;
alter table public.audit_events add constraint audit_events_event_check check (event in (
  'created', 'sent', 'viewed', 'consented', 'verified', 'verification_failed',
  'signed', 'declined', 'reminded_manual', 'email_sent', 'completed', 'voided',
  'deadline_changed', 'expired', 'reminded_auto', 'reauthentication_failed',
  'copied', 'signer_corrected', 'approved', 'rejected', 'document_viewed', 'email_failed'
));

-- Project committed domain events without copying recipient data or signing secrets.
create function public.project_envelope_notification() returns trigger
language plpgsql set search_path = pg_catalog, public as $$
declare
  event_kind text;
begin
  if current_setting('lawup.restoring_backup', true) = 'on' then
    return new;
  end if;
  event_kind := case
    when new.event = 'email_sent' and new.metadata->>'template' = 'signing_invitation' then 'invitation'
    when new.event = 'viewed' then 'link_opened'
    when new.event = 'document_viewed' then 'document_viewed'
    when new.event in ('signed', 'approved') then 'signed'
    when new.event in ('declined', 'rejected') then 'declined'
    when new.event = 'completed' then 'completed'
    when new.event = 'expired' then 'expired'
    when new.event = 'email_failed' then 'email_failed'
    when new.event in ('reminded_manual', 'reminded_auto') then 'reminder'
    when new.event = 'verified' and new.metadata->>'method' = 'email_code' then 'email_verified'
  end;
  if event_kind is null then
    return new;
  end if;

  insert into public.notifications (audit_event_id, user_id, envelope_id, event, created_at)
    select new.id, e.user_id, e.id, event_kind, new.created_at
    from public.envelopes e
    cross join public.notification_policy p
    left join public.notification_preferences u on u.user_id = e.user_id
    where e.id = new.envelope_id and event_kind = any(p.in_app_events)
      and coalesce(u.in_app, true)
      and (e.notification_events is null or event_kind = any(e.notification_events));

  if found then
    perform pg_notify('lawup_notifications', (select user_id from public.envelopes where id = new.envelope_id));
  end if;

  insert into public.notification_deliveries (audit_event_id, user_id, envelope_id, event, recipient_email)
    select new.id, e.user_id, e.id, event_kind, a.email
    from public.envelopes e
    join public."user" a on a.id = e.user_id and a."emailVerified"
    cross join public.notification_policy p
    left join public.notification_preferences u on u.user_id = e.user_id
    where e.id = new.envelope_id and event_kind = any(p.email_events)
      and coalesce(u.email, true)
      and (e.notification_events is null or event_kind = any(e.notification_events));
  return new;
end;
$$;

create trigger project_envelope_notification after insert on public.audit_events
  for each row execute function public.project_envelope_notification();
