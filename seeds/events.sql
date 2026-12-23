-- Seeds 12 active events for 2027, all owned by one existing creator.
--
--   psql $env:DATABASE_URL -f backend/seeds/events.sql
--
-- Or paste the whole file into the Neon console's SQL Editor and press Run.
--
-- Safe to run more than once: each event carries a fixed publicId, and a
-- re-run skips the ones already there. Everything happens in one transaction,
-- so a failure leaves the database untouched.
--
-- gen_random_uuid() is built into PostgreSQL 13 and later. On an older server,
-- run `CREATE EXTENSION IF NOT EXISTS pgcrypto;` first as a superuser.
--
-- This file does not touch the "user" table. If the events don't show up under
-- "My events", check that the creator has the 'creator' role: the app stores
-- roles as a text[] of 'creator' / 'eventee' on "user"."roles".

BEGIN;

-- CHANGE THIS to the email of the creator the events should belong to.
SET seed.creator_email = 'prestigensien45@gmail.com';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM "user" WHERE email = current_setting('seed.creator_email')
    ) THEN
        RAISE EXCEPTION
            'No user with email %. Nothing was seeded: edit the email at the top of this file.',
            current_setting('seed.creator_email');
    END IF;
END
$$;

INSERT INTO "event" (
    id, title, summary, description, organizer, "eventType", category,
    "imageUrl", date, "endDate", "venueAddress", "locationType", "meetingLink",
    latitude, longitude, agenda, tickets, status, "publicId", capacity,
    "refundPolicy", "creatorId"
)
SELECT
    gen_random_uuid(), v.title, v.summary, v.description, v.organizer,
    v.event_type, v.category, v.image_url, v.starts_at, v.ends_at,
    v.venue_address, v.location_type, v.meeting_link, v.latitude, v.longitude,
    v.agenda, v.tickets, 'ACTIVE', v.public_id, v.capacity, v.refund_policy,
    creator.id
FROM (
    VALUES
    (
        'Lagos AI & Machine Learning Summit 2027',
        'Nigeria''s premier gathering for AI researchers, engineers and builders.',
        'Two days of technical talks, hands-on workshops and live demos covering LLMs, computer vision and responsible AI, with speakers from leading African startups. Networking dinner included on day one.',
        'AI Nigeria Foundation',
        'Conference', 'Technology',
        'https://images.unsplash.com/photo-1677442135703-1787eea5ce01?w=800&q=80',
        '2027-03-11 09:00:00+01'::timestamptz, '2027-03-12 18:00:00+01'::timestamptz,
        'Eko Convention Centre, Victoria Island, Lagos', 'venue', NULL,
        6.428100::numeric(10,6), 3.421900::numeric(10,6),
        '[{"title":"Registration & networking breakfast","startTime":"08:00 AM","endTime":"09:00 AM","host":"Event team","description":"Check in, grab coffee, meet other attendees"},{"title":"Opening keynote: the state of AI in Africa","startTime":"09:00 AM","endTime":"10:30 AM","host":"Dr. Amina Suleiman","description":"Where African AI stands globally"},{"title":"Workshop: fine-tuning LLMs on low-resource languages","startTime":"02:00 PM","endTime":"04:00 PM","host":"Emeka Okafor","description":"Hands-on session, bring your laptop"}]'::jsonb,
        '[{"name":"Early Bird","price":"15000","quantity":"200","isFree":false},{"name":"Standard","price":"25000","quantity":"400","isFree":false},{"name":"VIP","price":"50000","quantity":"100","isFree":false}]'::jsonb,
        'a1b2c3d4e5f60001', 800,
        'Full refund up to 14 days before the event, then 50% up to 48 hours before.'
    ),
    (
        'Web3 Builders Weekend — Abuja',
        'A free two-day hackathon for developers shipping on-chain in Nigeria.',
        'Teams of up to four build and ship a working prototype across one weekend. Mentors from local protocol teams sit with every table, and the demo session is open to the public. Laptops and a GitHub account are all you need.',
        'Abuja Web3 Collective',
        'Hackathon', 'Technology',
        'https://images.unsplash.com/photo-1639762681485-074b7f938ba0?w=800&q=80',
        '2027-04-17 10:00:00+01'::timestamptz, '2027-04-18 20:00:00+01'::timestamptz,
        'Ventures Park, Wuse 2, Abuja', 'venue', NULL,
        9.076000::numeric(10,6), 7.398600::numeric(10,6),
        '[{"title":"Team forming & brief","startTime":"10:00 AM","endTime":"11:00 AM","host":"Organisers","description":"Pitch an idea or join a table"},{"title":"Build time","startTime":"11:00 AM","endTime":"08:00 PM","host":"Mentors on hand","description":"Heads down, mentors circulating"},{"title":"Demos & judging","startTime":"04:00 PM","endTime":"07:00 PM","host":"Judging panel","description":"Five minutes a team, open to the public"}]'::jsonb,
        '[{"name":"Builder","price":"0","quantity":"120","isFree":true},{"name":"Spectator","price":"0","quantity":"80","isFree":true}]'::jsonb,
        'a1b2c3d4e5f60002', 200,
        'Free event. Please release your spot if you cannot make it.'
    ),
    (
        'Afrobeats Live: Lagos Night',
        'One night, six artists, and the sound that took Lagos to the world.',
        'An outdoor concert running from sundown to midnight, with a headline set announced four weeks ahead. Food and drink vendors on site. Gates close at 9pm, so arrive early.',
        'Island Sound Live',
        'Concert', 'Music',
        'https://images.unsplash.com/photo-1470229722913-7c0e2dbbafd3?w=800&q=80',
        '2027-05-29 18:00:00+01'::timestamptz, '2027-05-30 00:00:00+01'::timestamptz,
        'Muri Okunola Park, Victoria Island, Lagos', 'venue', NULL,
        6.431700::numeric(10,6), 3.424500::numeric(10,6),
        '[{"title":"Gates open","startTime":"06:00 PM","endTime":"07:00 PM","host":"Event team","description":"Bag checks at the Ahmadu Bello gate"},{"title":"Opening sets","startTime":"07:00 PM","endTime":"09:30 PM","host":"Four support acts","description":"Forty minutes each"},{"title":"Headline set","startTime":"10:00 PM","endTime":"11:45 PM","host":"To be announced","description":"Announced four weeks before the show"}]'::jsonb,
        '[{"name":"General","price":"8000","quantity":"2500","isFree":false},{"name":"Fan Pit","price":"20000","quantity":"400","isFree":false},{"name":"Table for 4","price":"150000","quantity":"40","isFree":false}]'::jsonb,
        'a1b2c3d4e5f60003', 3000,
        'No refunds within 7 days of the show. Tickets transfer freely before then.'
    ),
    (
        'Remote Product Design Clinic',
        'Bring one screen, leave with a critique you can act on this week.',
        'A live online clinic for product designers. Six participants each get fifteen minutes of structured critique on work in progress, and everyone else watches. Recording shared with attendees afterwards.',
        'Praxis Design Studio',
        'Workshop', 'Design',
        'https://images.unsplash.com/photo-1587440871875-191322ee64b0?w=800&q=80',
        '2027-06-10 17:00:00+01'::timestamptz, '2027-06-10 19:30:00+01'::timestamptz,
        NULL, 'online', 'https://meet.google.com/eventful-design-clinic',
        NULL, NULL,
        '[{"title":"How this clinic runs","startTime":"05:00 PM","endTime":"05:15 PM","host":"Facilitator","description":"Ground rules for useful critique"},{"title":"Critique rounds","startTime":"05:15 PM","endTime":"07:00 PM","host":"Facilitator & guests","description":"Six slots, fifteen minutes each"},{"title":"Open questions","startTime":"07:00 PM","endTime":"07:30 PM","host":"All","description":"Anything that came up along the way"}]'::jsonb,
        '[{"name":"Hot Seat","price":"12000","quantity":"6","isFree":false},{"name":"Observer","price":"3000","quantity":"100","isFree":false}]'::jsonb,
        'a1b2c3d4e5f60004', 106,
        'Refundable up to 24 hours before the session.'
    ),
    (
        'Port Harcourt Food & Wine Festival',
        'Forty kitchens, one riverfront, and a weekend of eating through the Niger Delta.',
        'Regional cooks and city restaurants set up along the waterfront for three days. Tasting passes cover ten servings; a separate masterclass track runs each afternoon for a smaller group.',
        'Garden City Eats',
        'Festival', 'Food & Drink',
        'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?w=800&q=80',
        '2027-07-23 12:00:00+01'::timestamptz, '2027-07-25 21:00:00+01'::timestamptz,
        'Port Harcourt Pleasure Park, Port Harcourt', 'venue', NULL,
        4.815600::numeric(10,6), 7.049800::numeric(10,6),
        '[{"title":"Kitchens open","startTime":"12:00 PM","endTime":"09:00 PM","host":"Forty vendors","description":"Tasting passes scanned at each stall"},{"title":"Masterclass: pepper soup, properly","startTime":"03:00 PM","endTime":"04:30 PM","host":"Chef Ibiso Harry","description":"Twenty-five seats a day"}]'::jsonb,
        '[{"name":"Day Pass","price":"6500","quantity":"1200","isFree":false},{"name":"Weekend Pass","price":"15000","quantity":"500","isFree":false},{"name":"Masterclass Add-on","price":"9000","quantity":"75","isFree":false}]'::jsonb,
        'a1b2c3d4e5f60005', 1500,
        'Day passes are non-refundable. Weekend passes refund in full up to 10 days before.'
    ),
    (
        'Kano Startup Pitch Day',
        'Ten northern startups pitch to investors, with the room open to everyone else.',
        'A half-day pitch event for founders building in northern Nigeria. Each team gets six minutes and four minutes of questions. Investor office hours run after lunch, booked on the day.',
        'Kano Founders Network',
        'Networking', 'Business',
        'https://images.unsplash.com/photo-1559136555-9303baea8ebd?w=800&q=80',
        '2027-08-14 09:30:00+01'::timestamptz, '2027-08-14 16:00:00+01'::timestamptz,
        'Kano State ICT Hub, Kano', 'venue', NULL,
        12.002200::numeric(10,6), 8.591900::numeric(10,6),
        '[{"title":"Founder briefing","startTime":"09:30 AM","endTime":"10:00 AM","host":"Organisers","description":"Running order and stage check"},{"title":"Pitches","startTime":"10:00 AM","endTime":"01:00 PM","host":"Ten startups","description":"Six minutes, then four minutes of questions"},{"title":"Investor office hours","startTime":"02:00 PM","endTime":"04:00 PM","host":"Visiting funds","description":"Twenty-minute slots, booked on the day"}]'::jsonb,
        '[{"name":"Audience","price":"0","quantity":"250","isFree":true},{"name":"Founder","price":"5000","quantity":"10","isFree":false},{"name":"Investor","price":"25000","quantity":"30","isFree":false}]'::jsonb,
        'a1b2c3d4e5f60006', 290,
        'Founder and investor tickets refund in full up to 7 days before.'
    ),
    (
        'Ibadan Literary Weekend',
        'Two days of readings, craft talks and a bookshop that stays open late.',
        'Writers and readers gather for readings, panels on publishing in Nigeria, and workshops on fiction and poetry. The festival bookshop stocks every writer appearing on the programme.',
        'Ibadan Letters',
        'Festival', 'Arts & Culture',
        'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=800&q=80',
        '2027-09-18 10:00:00+01'::timestamptz, '2027-09-19 18:00:00+01'::timestamptz,
        'Cultural Centre, Mokola, Ibadan', 'venue', NULL,
        7.396200::numeric(10,6), 3.886800::numeric(10,6),
        '[{"title":"Opening reading","startTime":"10:00 AM","endTime":"11:30 AM","host":"Three writers","description":"New work, read aloud"},{"title":"Panel: publishing here, not abroad","startTime":"12:00 PM","endTime":"01:30 PM","host":"Editors and agents","description":"What the local market actually buys"},{"title":"Workshop: the first ten pages","startTime":"03:00 PM","endTime":"05:00 PM","host":"Workshop leader","description":"Thirty seats, bring a draft"}]'::jsonb,
        '[{"name":"Weekend Pass","price":"4000","quantity":"400","isFree":false},{"name":"Workshop Seat","price":"7500","quantity":"30","isFree":false},{"name":"Student","price":"1500","quantity":"150","isFree":false}]'::jsonb,
        'a1b2c3d4e5f60007', 580,
        'Full refund up to 7 days before the festival.'
    ),
    (
        'Uyo Gospel Night',
        'An evening of choral and contemporary gospel from across Akwa Ibom.',
        'Massed choirs from eight churches perform alongside two contemporary acts. The service portion runs ninety minutes, and the concert follows after a short break.',
        'Akwa Ibom Praise Union',
        'Concert', 'Faith',
        'https://images.unsplash.com/photo-1510915361894-db8b60106cb1?w=800&q=80',
        '2027-10-09 17:00:00+01'::timestamptz, '2027-10-09 22:00:00+01'::timestamptz,
        'Godswill Akpabio International Stadium, Uyo', 'venue', NULL,
        5.028100::numeric(10,6), 7.918100::numeric(10,6),
        '[{"title":"Doors open","startTime":"05:00 PM","endTime":"06:00 PM","host":"Ushers","description":"Seating by section"},{"title":"Massed choirs","startTime":"06:00 PM","endTime":"07:30 PM","host":"Eight church choirs","description":"Twelve minutes each"},{"title":"Concert","startTime":"08:00 PM","endTime":"10:00 PM","host":"Two guest artists","description":"Contemporary sets"}]'::jsonb,
        '[{"name":"General","price":"2000","quantity":"4000","isFree":false},{"name":"Reserved Seating","price":"7000","quantity":"600","isFree":false}]'::jsonb,
        'a1b2c3d4e5f60008', 4600,
        'Tickets are not refundable but may be transferred.'
    ),
    (
        'Benin City Short Film Screening',
        'Twelve Nigerian short films, screened once, with the directors in the room.',
        'A single-evening screening of twelve shorts under fifteen minutes, chosen from an open call. Each block is followed by a short conversation with the directors who made it.',
        'Edo Screen Collective',
        'Screening', 'Film',
        'https://images.unsplash.com/photo-1536440136628-849c177e76a1?w=800&q=80',
        '2027-11-13 18:30:00+01'::timestamptz, '2027-11-13 22:30:00+01'::timestamptz,
        'Victor Uwaifo Creative Hub, Benin City', 'venue', NULL,
        6.335000::numeric(10,6), 5.627400::numeric(10,6),
        '[{"title":"Block one: six shorts","startTime":"06:30 PM","endTime":"08:00 PM","host":"Programme team","description":"Followed by ten minutes of questions"},{"title":"Block two: six shorts","startTime":"08:30 PM","endTime":"10:00 PM","host":"Programme team","description":"Directors in attendance"}]'::jsonb,
        '[{"name":"General","price":"3500","quantity":"180","isFree":false},{"name":"Filmmaker","price":"1500","quantity":"40","isFree":false}]'::jsonb,
        'a1b2c3d4e5f60009', 220,
        'Refundable up to 48 hours before the screening.'
    ),
    (
        'Calabar Carnival Warm-Up Street Party',
        'The street party that opens carnival season, before the bands take over.',
        'A single afternoon and evening of music trucks, food stalls and costume previews along Marian Road, two weeks before the main carnival. Free to walk in; the viewing stands are ticketed.',
        'Cross River Carnival Commission',
        'Festival', 'Arts & Culture',
        'https://images.unsplash.com/photo-1533174072545-7a4b6ad7a6c3?w=800&q=80',
        '2027-12-04 14:00:00+01'::timestamptz, '2027-12-04 23:00:00+01'::timestamptz,
        'Marian Road, Calabar', 'venue', NULL,
        4.982400::numeric(10,6), 8.334100::numeric(10,6),
        '[{"title":"Trucks roll out","startTime":"02:00 PM","endTime":"05:00 PM","host":"Six bands","description":"Route runs from Marian to Ndidem Usang Iso"},{"title":"Costume preview","startTime":"05:30 PM","endTime":"07:00 PM","host":"Carnival bands","description":"First look at this year''s costumes"},{"title":"Street party","startTime":"07:00 PM","endTime":"11:00 PM","host":"Resident DJs","description":"Food stalls open throughout"}]'::jsonb,
        '[{"name":"Street Access","price":"0","quantity":"0","isFree":true},{"name":"Viewing Stand","price":"12000","quantity":"500","isFree":false},{"name":"Stand & Catering","price":"30000","quantity":"120","isFree":false}]'::jsonb,
        'a1b2c3d4e5f6000a', 5000,
        'Viewing stand tickets refund in full up to 14 days before.'
    ),
    (
        'Abeokuta Rock City Marathon 2027',
        'A full marathon, a half and a 10K, finishing under Olumo Rock.',
        'Chip-timed road races on a closed course, starting at dawn to beat the heat. Water stations every three kilometres, and a cut-off of six hours for the full marathon.',
        'Ogun State Athletics Board',
        'Race', 'Sports',
        'https://images.unsplash.com/photo-1452626038306-9aae5e071dd3?w=800&q=80',
        '2027-01-23 06:00:00+01'::timestamptz, '2027-01-23 14:00:00+01'::timestamptz,
        'Olumo Rock Tourist Complex, Abeokuta', 'venue', NULL,
        7.152000::numeric(10,6), 3.349200::numeric(10,6),
        '[{"title":"Race pack collection","startTime":"05:00 AM","endTime":"05:45 AM","host":"Race officials","description":"Bring photo ID"},{"title":"Full marathon start","startTime":"06:00 AM","endTime":"06:10 AM","host":"Starter","description":"Wave start by predicted finish time"},{"title":"Half and 10K start","startTime":"06:30 AM","endTime":"06:45 AM","host":"Starter","description":"Separate corrals"}]'::jsonb,
        '[{"name":"Marathon","price":"10000","quantity":"800","isFree":false},{"name":"Half Marathon","price":"7000","quantity":"1200","isFree":false},{"name":"10K","price":"4000","quantity":"1500","isFree":false}]'::jsonb,
        'a1b2c3d4e5f6000b', 3500,
        'Entries transfer between runners up to 14 days before. No refunds.'
    ),
    (
        'Enugu Tech Career Fair',
        'Twenty-five employers hiring in the South East, in one hall for one day.',
        'Employers run stands and on-the-spot interviews for engineering, data and support roles. CV review desks are staffed all day, and a short talk track covers interviewing and salary negotiation.',
        'Enugu Tech Hub',
        'Career Fair', 'Career',
        'https://images.unsplash.com/photo-1521737604893-d14cc237f11d?w=800&q=80',
        '2027-02-20 09:00:00+01'::timestamptz, '2027-02-20 17:00:00+01'::timestamptz,
        'Enugu International Conference Centre, Enugu', 'venue', NULL,
        6.459000::numeric(10,6), 7.548600::numeric(10,6),
        '[{"title":"Hall opens","startTime":"09:00 AM","endTime":"05:00 PM","host":"Twenty-five employers","description":"Stands and on-the-spot interviews"},{"title":"Talk: what interviewers actually ask","startTime":"11:00 AM","endTime":"12:00 PM","host":"Hiring managers","description":"Panel, then questions"},{"title":"CV review desk","startTime":"01:00 PM","endTime":"04:00 PM","host":"Volunteer reviewers","description":"Fifteen minutes a person, first come"}]'::jsonb,
        '[{"name":"Job Seeker","price":"0","quantity":"900","isFree":true},{"name":"Priority Entry","price":"2500","quantity":"200","isFree":false},{"name":"Exhibitor","price":"60000","quantity":"25","isFree":false}]'::jsonb,
        'a1b2c3d4e5f6000c', 1100,
        'Exhibitor stands refund 50% up to 21 days before, nothing after.'
    )
) AS v (
    title, summary, description, organizer, event_type, category, image_url,
    starts_at, ends_at, venue_address, location_type, meeting_link,
    latitude, longitude, agenda, tickets, public_id, capacity, refund_policy
)
CROSS JOIN (
    SELECT id FROM "user" WHERE email = current_setting('seed.creator_email')
) AS creator
ON CONFLICT ("publicId") DO NOTHING;

COMMIT;
