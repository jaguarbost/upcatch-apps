begin;

-- Read only: derive city and activity from the confirmed pair, never the current
-- profile city or a caller-supplied city. The admin catalogue stays admin-owned.
create function public.my_venue_suggestion_context(p_meetup uuid default null,p_post uuid default null)
returns table(city_slug text,intent text)
language plpgsql stable security definer set search_path='' as $$
begin
 if not private.is_confirmed() or (p_meetup is null)=(p_post is null) then return; end if;
 if p_meetup is not null then
   return query select c.slug,d.intent
   from public.meetups m
   join public.cities c on c.id=m.city_id
   join private.meetup_details d on d.meetup_id=m.id
   join public.meetup_participants member on member.meetup_id=m.id and member.user_id=auth.uid() and member.status='reserved'
   where m.id=p_meetup and m.status='confirmed' and m.ends_at>now()
     and (select count(*) from public.meetup_participants pair where pair.meetup_id=m.id and pair.status='reserved')=2;
 else
   return query select c.slug,p.intent
   from private.scheduled_posts p
   join public.cities c on c.id=p.city_id
   join private.scheduled_post_requests r on r.post_id=p.id and r.status='accepted'
   where p.id=p_post and p.status='matched' and p.starts_at+make_interval(mins=>p.duration_min)>now()
     and (p.author_id=auth.uid() or r.user_id=auth.uid());
 end if;
end $$;
revoke all on function public.my_venue_suggestion_context(uuid,uuid) from public,anon,authenticated;
grant execute on function public.my_venue_suggestion_context(uuid,uuid) to authenticated;

notify pgrst,'reload schema';
commit;
