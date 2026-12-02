delete from analytics.sessions where entry_path like '/\_\_verificacao%';

delete from analytics.visitors v where not exists (select 1 from analytics.sessions s where s.visitor_id = v.id);
