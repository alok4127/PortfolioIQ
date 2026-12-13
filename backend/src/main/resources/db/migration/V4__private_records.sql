create table vault_check (id integer primary key, proof text not null);
alter table portfolio add column private_name text;
alter table holding alter column symbol drop not null;
alter table holding alter column quantity drop not null;
alter table holding add column private_data text;
alter table holding add column symbol_tag varchar(64);
create unique index holding_tag on holding(portfolio_id,symbol_tag);
alter table trade_record alter column symbol drop not null;
alter table trade_record alter column side drop not null;
alter table trade_record alter column quantity drop not null;
alter table trade_record alter column unit_price drop not null;
alter table trade_record alter column fee drop not null;
alter table trade_record alter column trade_date drop not null;
alter table trade_record add column private_data text;
alter table audit_log add column private_detail text;
alter table snapshot add column private_payload text;
create index audit_portfolio_cursor on audit_log(portfolio_id,id);
create table passkey (
 credential varchar(1400) primary key, account_id bigint not null references account(id),
 public_key text not null, sign_count bigint not null, backup_eligible boolean not null,
 handle varchar(64) not null, created_at timestamp with time zone default current_timestamp not null
);
create index passkey_owner on passkey(account_id);
create table alert_delivery (
 event_id bigint primary key references account_event(id),
 attempts integer default 0 not null, next_attempt timestamp with time zone default current_timestamp not null,
 delivered_at timestamp with time zone
);
