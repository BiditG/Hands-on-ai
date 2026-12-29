-- The template is private. Coordinates are fractions measured from the top left.
create table if not exists public.certificate_template_settings (
  id integer primary key check (id = 1),
  template_path text,
  name_x numeric not null default 0.5 check (name_x between 0 and 1),
  name_y numeric not null default 0.55 check (name_y between 0 and 1),
  font_scale numeric not null default 0.045 check (font_scale between 0.01 and 0.15),
  name_color text not null default '#172840' check (name_color ~ '^#[0-9A-Fa-f]{6}$'),
  updated_at timestamptz not null default now()
);
insert into public.certificate_template_settings(id) values (1) on conflict do nothing;
alter table public.certificate_template_settings enable row level security;
revoke all on public.certificate_template_settings from anon, authenticated;
grant all on public.certificate_template_settings to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('certificate-templates','certificate-templates',false,5242880,array['image/png','image/jpeg'])
on conflict(id) do update set public=false, file_size_limit=excluded.file_size_limit, allowed_mime_types=excluded.allowed_mime_types;
update storage.buckets set file_size_limit=15728640 where id='certificates';

alter table public.certificates alter column score_percentage drop not null;
alter table public.certificates drop constraint if exists certificates_score_percentage_check;
alter table public.certificates add constraint certificates_score_percentage_check check (score_percentage is null or score_percentage >= 60);
alter table public.certificates add column if not exists issuance_method text not null default 'ASSESSMENT' check (issuance_method in ('ASSESSMENT','ADMIN'));
alter table public.certificates add column if not exists recipient_email text;
alter table public.certificates add column if not exists email_sent_at timestamptz;
alter table public.certificates add column if not exists email_claim_until timestamptz;
alter table public.certificates add column if not exists email_error text;
