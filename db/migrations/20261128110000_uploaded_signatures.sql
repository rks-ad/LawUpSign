alter table public.fields drop constraint fields_input_method_check;

alter table public.fields add constraint fields_input_method_check
  check (input_method is null or input_method in ('typed', 'drawn', 'uploaded', 'auto'));
