-- Behaviour tests for Phase 3 (submissions → review → decision → revision → publish →
-- comments/likes → correction → withdrawal), run via supabase/tests/run-local.sh.
-- Every check prints PASS/FAIL; "expect error" lines show the error that IS the pass.
\set ON_ERROR_STOP 0
\pset tuples_only on
\pset format unaligned

\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set R '''aaaaaaaa-0000-0000-0000-000000000002'''
\set E '''aaaaaaaa-0000-0000-0000-000000000003'''
\set X '''aaaaaaaa-0000-0000-0000-000000000004'''
\set as_alice  'reset role; select set_config(''request.jwt.claim.sub'', ''aaaaaaaa-0000-0000-0000-000000000001'', false); set role authenticated;'
\set as_rev    'reset role; select set_config(''request.jwt.claim.sub'', ''aaaaaaaa-0000-0000-0000-000000000002'', false); set role authenticated;'
\set as_editor 'reset role; select set_config(''request.jwt.claim.sub'', ''aaaaaaaa-0000-0000-0000-000000000003'', false); set role authenticated;'
\set as_reader 'reset role; select set_config(''request.jwt.claim.sub'', ''aaaaaaaa-0000-0000-0000-000000000004'', false); set role authenticated;'
\set as_anon   'reset role; select set_config(''request.jwt.claim.sub'', '''', false); set role anon;'
\set as_admin  'reset role; select set_config(''request.jwt.claim.sub'', '''', false);'

-- setup (as postgres)
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
 (:A, 'alice@uni.edu', '{"full_name":"Alice Author","affiliation":"Uni A","orcid":"0000-0002-1825-0097"}', now()),
 (:R, 'rob@uni.edu',   '{"full_name":"Rob Reviewer"}', now()),
 (:E, 'eve@uni.edu',   '{"full_name":"Eve Editor"}', now()),
 (:X, 'xia@uni.edu',   '{"full_name":"Xia Reader"}', now());
insert into public.user_roles (user_id, role) values (:R, 'reviewer'), (:E, 'editor');
update public.site_settings set value = '"double_blind"' where key = 'review_model';

\echo '── 1. Draft'
:as_alice
select public.create_submission_draft(1::smallint) as sub \gset
select id as v1 from public.submission_versions where submission_id = :'sub' \gset
select 'PASS draft created with ref ' || ref from public.submissions where id = :'sub';
select case when count(*) = 1 and bool_and(is_corresponding) and min(full_name) = 'Alice Author' then 'PASS corresponding author prefilled from profile' else 'FAIL author prefill' end from public.submission_authors where version_id = :'v1';
:as_reader
select case when count(*) = 0 then 'PASS other users cannot see the draft' else 'FAIL draft visible to others' end from public.submissions where id = :'sub';

\echo '── 2. Edit draft, files, limits'
:as_alice
update public.submission_versions set title = 'Sleep and memory in adolescent learners', abstract = 'Too short' where id = :'v1';
update public.version_bodies set body_html = '<p>Full text of the study.</p>' where version_id = :'v1';
select public.set_version_keywords(:'v1', array['Sleep', 'Memory consolidation', 'sleep']);
select case when count(*) = 2 then 'PASS keywords de-duplicated by slug' else 'FAIL keywords ' || count(*) end from public.version_keywords where version_id = :'v1';
insert into public.submission_files (submission_id, version_id, kind, storage_path, file_name, mime_type, bytes)
values (:'sub', :'v1', 'manuscript', :'sub' || '/' || :'v1' || '/manuscript.pdf', 'manuscript.pdf', 'application/pdf', 120000);
insert into public.submission_files (submission_id, version_id, kind, storage_path, file_name, mime_type, bytes, contains_identity)
values (:'sub', :'v1', 'supplementary', :'sub' || '/' || :'v1' || '/title-page.pdf', 'title-page.pdf', 'application/pdf', 5000, true);
\echo 'expect error: file too large'
insert into public.submission_files (submission_id, version_id, kind, storage_path, file_name, mime_type, bytes)
values (:'sub', :'v1', 'image', :'sub' || '/' || :'v1' || '/big.png', 'big.png', 'image/png', 30000000);
\echo 'expect error: wrong type'
insert into public.submission_files (submission_id, version_id, kind, storage_path, file_name, mime_type, bytes)
values (:'sub', :'v1', 'manuscript', :'sub' || '/' || :'v1' || '/x.exe', 'x.exe', 'application/x-msdownload', 100);
insert into storage.objects (bucket_id, name) values ('submissions', :'sub' || '/' || :'v1' || '/manuscript.pdf'), ('submissions', :'sub' || '/' || :'v1' || '/title-page.pdf');
select 'PASS author uploaded to own version folder';
:as_reader
\echo 'expect error: reader cannot upload into someone else''s submission'
insert into storage.objects (bucket_id, name) values ('submissions', :'sub' || '/' || :'v1' || '/evil.pdf');

\echo '── 3. Submit'
:as_alice
\echo 'expect error: abstract too short'
select public.submit_submission(:'sub');
update public.submission_versions set abstract = 'We followed secondary-school students across a full term, pairing sleep tracking with retention tests.' where id = :'v1';
select public.submit_submission(:'sub');
select case when status = 'submitted' and current_version_id = :'v1' then 'PASS submitted' else 'FAIL submit ' || status end from public.submissions where id = :'sub';
select case when public.has_role('author') then 'PASS first submission granted author role' else 'FAIL author role' end;
update public.submission_versions set title = 'Changed after submit' where id = :'v1';
select case when title <> 'Changed after submit' then 'PASS submitted version is frozen (title)' else 'FAIL version editable after submit' end from public.submission_versions where id = :'v1';
update public.version_bodies set body_html = 'hacked' where version_id = :'v1';
select case when body_html <> 'hacked' then 'PASS submitted body is frozen' else 'FAIL body editable' end from public.version_bodies where version_id = :'v1';
\echo 'expect error: cannot add files to a submitted version'
insert into public.submission_files (submission_id, version_id, kind, storage_path, file_name, mime_type, bytes)
values (:'sub', :'v1', 'figure', :'sub' || '/' || :'v1' || '/fig.png', 'fig.png', 'image/png', 100);
\echo 'expect error: author cannot assign reviewers'
select public.assign_reviewer(:'sub', :R);

\echo '── 4. Editorial check & reviewer assignment'
:as_editor
select public.start_editorial_check(:'sub');
:as_admin
insert into public.user_roles (user_id, role) values (:A, 'reviewer');
:as_editor
\echo 'expect error: author (even with reviewer role) cannot review own paper'
select public.assign_reviewer(:'sub', :A);
\echo 'expect error: reader lacks reviewer role'
select public.assign_reviewer(:'sub', :X);
select public.assign_reviewer(:'sub', :R, now() + interval '14 days') as rev \gset
select case when status = 'in_review' then 'PASS assigning a reviewer moves it to in_review' else 'FAIL ' || status end from public.submissions where id = :'sub';

\echo '── 5. Double-blind: reviewer sees no identities'
:as_rev
select case when count(*) = 0 then 'PASS reviewer cannot read submissions table' else 'FAIL' end from public.submissions;
select case when count(*) = 0 then 'PASS reviewer cannot read authors table' else 'FAIL authors visible' end from public.submission_authors;
select case when count(*) = 0 then 'PASS reviewer cannot read bodies directly' else 'FAIL' end from public.version_bodies;
select case when count(*) = 0 then 'PASS reviewer cannot read profiles of others' else 'FAIL' end from public.profiles where id <> :R;
select case when count(*) = 1 then 'PASS reviewer sees assignment list' else 'FAIL' end from public.my_review_assignments();
select case when (p -> 'authors') = 'null'::jsonb and p #>> '{version,title}' like 'Sleep%' and p #>> '{version,body_html}' like '%Full text%'
            then 'PASS packet has title+body but no authors' else 'FAIL packet ' || p::text end
from (select public.get_review_packet(:'rev') as p) t;
select case when jsonb_array_length(public.get_review_packet(:'rev') -> 'files') = 1 then 'PASS identifying file (title page) hidden from reviewer' else 'FAIL files' end;
select case when public.get_review_packet(:'rev')::text not ilike '%alice%' then 'PASS no author name anywhere in packet' else 'FAIL name leaked' end;
select case when count(*) = 1 then 'PASS reviewer can open manuscript file' else 'FAIL manuscript storage' end from storage.objects where name like '%manuscript.pdf';
select case when count(*) = 0 then 'PASS reviewer cannot open identifying file' else 'FAIL identity file readable' end from storage.objects where name like '%title-page.pdf';
update public.reviews set recommendation = 'minor_revision', comments_to_author = 'Please clarify the sampling method and add a limitations section.', comments_to_editor = 'Solid work.' where id = :'rev';
select public.submit_review(:'rev');
select case when status = 'submitted' then 'PASS review submitted' else 'FAIL' end from public.reviews where id = :'rev';

\echo '── 6. Authors never see reviewer identity'
:as_alice
select case when count(*) = 0 then 'PASS author cannot read reviews table' else 'FAIL' end from public.reviews;
select case when count(*) = 0 then 'PASS no review comments before a decision' else 'FAIL' end from public.author_reviews(:'sub');
:as_editor
select public.record_decision(:'sub', 'revise', 'Please address the reviewer comments.');
:as_alice
select case when count(*) = 1 and min(reviewer_label) = 'Reviewer 1' and min(comments_to_author) like 'Please clarify%' then 'PASS author sees "Reviewer 1" + comments only' else 'FAIL' end from public.author_reviews(:'sub');
select case when count(*) = 1 then 'PASS author sees the decision note' else 'FAIL' end from public.editorial_decisions where submission_id = :'sub';

\echo '── 7. Revision'
select public.start_revision(:'sub') as v2 \gset
select case when version = 2 and title like 'Sleep%' then 'PASS revision v2 copies v1' else 'FAIL' end from public.submission_versions where id = :'v2';
select case when count(*) = 2 then 'PASS files carried into v2' else 'FAIL files ' || count(*) end from public.submission_files where version_id = :'v2';
update public.submission_versions set title = 'Sleep-dependent memory consolidation in adolescent learners' where id = :'v2';
\echo 'expect error: cannot delete a file still used by submitted v1'
delete from storage.objects where name like '%manuscript.pdf';
select case when count(*) = 2 then 'PASS shared file kept' else 'FAIL shared file deleted' end from storage.objects where bucket_id = 'submissions';
select public.submit_submission(:'sub');
:as_editor
select public.record_decision(:'sub', 'accept', null);
:as_alice
\echo 'expect error: author cannot publish'
select public.publish_submission(:'sub');
:as_editor
insert into public.volumes (number, year) values (1, 2026);
insert into public.issues (volume_id, number, label, published_at, is_current) values (1, 1, '[Month Year]', now(), true);
select public.publish_submission(:'sub', 1) as art \gset
update public.articles set doi = '10.12345/usj.000001' where id = :'art';
select 'PASS published as ' || slug || ' (paper ' || paper_no || ')' from public.articles where id = :'art';

\echo '── 8. Public vs members'
:as_anon
select case when count(*) = 1 then 'PASS anyone sees the article' else 'FAIL' end from public.articles;
select case when count(*) = 1 then 'PASS anyone sees the published title/abstract (v2 only)' else 'FAIL versions ' || count(*) end from public.submission_versions;
\echo 'expect error: anonymous visitors cannot read full text'
select count(*) from public.version_bodies;
select version_id as pubv from public.articles limit 1 \gset
select case when count(*) = 1 and min(full_name) = 'Alice Author' and min(orcid) = '0000-0002-1825-0097' then 'PASS public author list (name, affiliation, ORCID)' else 'FAIL' end from public.published_authors(:'pubv');
\echo 'expect error: published_authors has no email column'
select email from public.published_authors(:'pubv');
select case when count(*) = 0 then 'PASS unpublished version authors not exposed' else 'FAIL draft authors exposed' end from public.published_authors(:'v1');
\echo 'expect error: visitors cannot call internal helpers'
select public.can_edit_version(:'v1');
select case when count(*) = 1 then 'PASS search by keyword finds it' else 'FAIL search' end from public.search_articles('memory');
select case when count(*) = 1 then 'PASS search by author name' else 'FAIL' end from public.search_articles('alice');
select case when count(*) = 1 then 'PASS search by DOI URL' else 'FAIL doi' end from public.search_articles('https://doi.org/10.12345/usj.000001');
select case when count(*) = 0 then 'PASS search miss returns nothing' else 'FAIL' end from public.search_articles('volcano');
select case when count(*) = 1 then 'PASS filter by discipline' else 'FAIL' end from public.search_articles(null, 'life-sciences');
:as_reader
select case when count(*) = 1 then 'PASS signed-in reader reads full text' else 'FAIL' end from public.version_bodies;
select case when count(*) >= 1 then 'PASS signed-in reader can open published media' else 'FAIL' end from storage.objects where name like '%manuscript.pdf';

\echo '── 9. Comments & likes'
insert into public.comments (article_id, body) values (:'art', 'Was there any difference between early and late start times?');
:as_anon
select case when count(*) = 0 then 'PASS pending comment not public' else 'FAIL' end from public.comments;
:as_reader
select case when count(*) = 1 and bool_and(is_mine) then 'PASS reader sees own pending comment' else 'FAIL' end from public.get_article_comments(:'art');
\echo 'expect error: reader cannot self-approve'
update public.comments set status = 'approved';
select id as cmt from public.comments limit 1 \gset
:as_editor
select public.moderate_comment(:'cmt', true);
:as_anon
select case when count(*) = 1 and min(author_name) = 'Xia Reader' then 'PASS approved comment public with display name' else 'FAIL' end from public.get_article_comments(:'art');
:as_reader
insert into public.likes (article_id) values (:'art');
\echo 'expect error: cannot like on behalf of someone else'
insert into public.likes (article_id, user_id) values (:'art', :A);
select case when like_count = 1 and comment_count = 1 then 'PASS like and comment counters' else 'FAIL counters ' || like_count || '/' || comment_count end from public.articles where id = :'art';

\echo '── 10. Change requests: correction'
\echo 'expect error: non-author cannot request changes'
insert into public.change_requests (article_id, type, reason) values (:'art', 'correction', 'I want to change it');
:as_alice
insert into public.change_requests (article_id, type, reason, proposed_changes) values (:'art', 'correction', 'Typo in the second table caption.', 'Table 2: 4 weeks, not 4 days.');
update public.submission_versions set title = 'Author edits published paper' where id = :'v2';
select case when title not like 'Author edits%' then 'PASS author cannot edit the published version' else 'FAIL' end from public.submission_versions where id = :'v2';
:as_editor
select id as cr from public.change_requests limit 1 \gset
select public.decide_change_request(:'cr', true, 'Approved.');
select public.start_correction(:'cr') as v3 \gset
update public.submission_versions set title = 'Sleep-dependent memory consolidation in adolescent learners (corrected)' where id = :'v3';
select public.publish_correction(:'cr');
:as_anon
select case when count(*) = 2 then 'PASS version history public (v2 + corrected v3)' else 'FAIL history ' || count(*) end from public.submission_versions;
select case when v.title like '%(corrected)' then 'PASS article now shows corrected version' else 'FAIL' end from public.articles a join public.submission_versions v on v.id = a.version_id;

\echo '── 11. Single-blind switch'
:as_admin
update public.site_settings set value = '"single_blind"' where key = 'review_model';
:as_rev
select case when public.get_review_packet(:'rev') -> 'authors' is not null and public.get_review_packet(:'rev')::text like '%Alice Author%' then 'PASS single-blind: reviewer sees author names' else 'FAIL' end;
:as_admin
update public.site_settings set value = '"double_blind"' where key = 'review_model';

\echo '── 12. Withdrawal & audit'
:as_alice
insert into public.change_requests (article_id, type, reason) values (:'art', 'withdrawal', 'Data error discovered in the main analysis.');
:as_editor
select id as wr from public.change_requests where type = 'withdrawal' \gset
select public.decide_change_request(:'wr', true, 'Withdrawn at the authors'' request.');
select case when a.withdrawn_at is not null and s.status = 'withdrawn' then 'PASS article withdrawn (stays on record with a note)' else 'FAIL' end from public.articles a join public.submissions s on s.id = a.submission_id;
select case when count(*) >= 10 then 'PASS audit trail recorded (' || count(*) || ' events)' else 'FAIL audit ' || count(*) end from public.audit_log;
:as_reader
select case when count(*) = 0 then 'PASS readers cannot see the audit log' else 'FAIL' end from public.audit_log;
reset role;

\echo '── 13. Phase 6: typesetting & public dates'
:as_admin
-- new manuscript through to accepted
:as_alice
select public.create_submission_draft(1::smallint) as s2 \gset
select id as s2v from public.submission_versions where submission_id = :'s2' \gset
update public.submission_versions set title = 'Typesetting test article', abstract = 'An abstract long enough to pass the submission checks for this second manuscript.' where id = :'s2v';
insert into public.submission_files (submission_id, version_id, kind, storage_path, file_name, mime_type, bytes)
values (:'s2', :'s2v', 'manuscript', :'s2' || '/' || :'s2v' || '/m.pdf', 'm.pdf', 'application/pdf', 100);
select public.submit_submission(:'s2');
\echo 'expect error: author cannot typeset'
select public.set_version_body(:'s2v', '<p>x</p>');
:as_editor
\echo 'expect error: not accepted yet'
select public.set_version_body(:'s2v', '<p>x</p>');
select public.record_decision(:'s2', 'accept', null);
select public.set_version_body(:'s2v', '<h2>Introduction</h2><p>Typeset text.</p>', 'Ref 1.');
select case when body_html like '%Typeset text%' then 'PASS editor typesets accepted version' else 'FAIL' end from public.version_bodies where version_id = :'s2v';
select public.publish_submission(:'s2') as art2 \gset
select case when received_at is not null and accepted_at is not null then 'PASS article carries received/accepted dates' else 'FAIL dates' end from public.articles where id = :'art2';
\echo 'expect error: published version needs a correction'
select public.set_version_body(:'s2v', '<p>changed</p>');
:as_anon
select case when count(*) = 1 then 'PASS dates readable publicly' else 'FAIL' end from public.articles where id = :'art2' and received_at is not null;
reset role;

\echo '── 14. Phase 7: archive search'
:as_anon
select case when count(*) = 1 then 'PASS prefix search ("memo" finds memory)' else 'FAIL prefix ' || count(*) end from public.search_articles('memo');
select case when count(*) = 1 then 'PASS prefix search on two words' else 'FAIL' end from public.search_articles('sleep consol');
select case when count(*) = 0 then 'PASS exclusion query not widened by prefix' else 'FAIL' end from public.search_articles('memory -sleep');
select case when count(*) = 2 then 'PASS several article types' else 'FAIL types ' || count(*) end from public.search_articles(null, null, null, array['original_research', 'review_article']::public.article_type[]);
select case when count(*) = 0 then 'PASS type filter excludes' else 'FAIL' end from public.search_articles(null, null, null, array['case_study']::public.article_type[]);
select case when min(paper_no) is not null and (array_agg(slug order by ordinality))[1] = (select slug from public.articles where id = :'art') then 'PASS sort by most liked' else 'FAIL liked' end
  from public.search_articles(null, null, null, null, null, 'liked') with ordinality;
select case when count(*) = 1 and min(volume) = 1 and min(issue) = 1 then 'PASS issue filter + issue details' else 'FAIL issue' end from public.search_articles(null, null, 1);
select case when 'Memory consolidation' = any(keywords) then 'PASS keywords returned' else 'FAIL kw' end from public.search_articles('memory');
select case when count(*) = 1 and min(article_count) = 1 then 'PASS archive_issues lists published issue with count' else 'FAIL archive_issues' end from public.archive_issues();
reset role;
:as_editor
insert into public.issues (volume_id, number, label) values (1, 2, '[Month Year]');
select id as hidden_issue from public.issues where number = 2 \gset
update public.articles set issue_id = :hidden_issue where id = :'art2';
:as_anon
select case when count(*) = 1 and min(issue) is null then 'PASS unpublished issue stays hidden in search' else 'FAIL hidden issue' end from public.search_articles('typesetting');
select case when count(*) = 0 then 'PASS cannot filter by unpublished issue' else 'FAIL' end from public.search_articles(null, null, :hidden_issue);
select case when count(*) = 1 then 'PASS archive_issues skips unpublished issues' else 'FAIL' end from public.archive_issues();
reset role;

\echo '── 15. Phase 8: discussion & moderation'
:as_reader
insert into public.comments (article_id, body) values (:'art2', '  Great paper — how was the typesetting validated?  ');
select id as c1 from public.comments where article_id = :'art2' and author_id = :X \gset
select case when body = 'Great paper — how was the typesetting validated?' then 'PASS comment body trimmed' else 'FAIL trim' end from public.comments where id = :'c1';
\echo 'expect error: cannot reply to a pending comment'
insert into public.comments (article_id, parent_id, body) values (:'art2', :'c1', 'Self reply while pending');
:as_editor
select case when count(*) = 1 and min(author_email) = 'xia@uni.edu' and min(article_title) = 'Typesetting test article' then 'PASS editor queue shows pending with author + article' else 'FAIL queue' end from public.moderation_queue('pending');
select case when pending = 1 and reported = 0 then 'PASS moderation counts' else 'FAIL counts ' || pending || '/' || reported end from public.moderation_counts();
select public.moderate_comment(:'c1', true);
:as_alice
insert into public.comments (article_id, parent_id, body) values (:'art2', :'c1', 'Thanks! We compared against the PDF proofs.');
select id as r1 from public.comments where parent_id = :'c1' \gset
\echo 'expect error: reply must be on the same article'
insert into public.comments (article_id, parent_id, body) values (:'art', :'c1', 'Wrong article reply');
:as_editor
select public.moderate_comment(:'r1', true);
:as_alice
\echo 'expect error: replies are one level deep'
insert into public.comments (article_id, parent_id, body) values (:'art2', :'r1', 'Nested reply');
:as_anon
select case when count(*) = 2 and bool_or(author_role = 'author' and parent_id is not null) and bool_or(author_role = 'reader') then 'PASS public thread with author badge on reply' else 'FAIL thread' end from public.get_article_comments(:'art2');
\echo 'expect error: visitors cannot open the moderation queue'
select count(*) from public.moderation_queue('pending');
:as_reader
\echo 'expect error: readers cannot open the moderation queue'
select count(*) from public.moderation_queue('pending');
\echo 'expect error: cannot report your own comment'
insert into public.comment_reports (comment_id, reason) values (:'c1', 'mine');
:as_alice
insert into public.comment_reports (comment_id, reason) values (:'c1', 'Off-topic advertising');
select case when bool_or(reported_by_me) then 'PASS reporter sees reported_by_me' else 'FAIL' end from public.get_article_comments(:'art2') where id = :'c1';
\echo 'expect error: one report per person'
insert into public.comment_reports (comment_id, reason) values (:'c1', 'again');
:as_reader
select case when count(*) = 0 then 'PASS reports are private to reporter + editors' else 'FAIL' end from public.comment_reports;
:as_editor
select case when count(*) = 1 and min(report_count) = 1 and min(report_reasons[1]) = 'Off-topic advertising' then 'PASS reported filter with reasons' else 'FAIL reported' end from public.moderation_queue('reported');
select public.moderate_comment(:'c1', false, 'Removed after a report: promotional.');
select case when count(*) = 0 then 'PASS reports cleared after decision' else 'FAIL' end from public.comment_reports;
select case when count(*) = 1 then 'PASS rejected filter' else 'FAIL' end from public.moderation_queue('rejected');
select case when comment_count = 1 then 'PASS counter drops when a comment is removed' else 'FAIL count ' || comment_count end from public.articles where id = :'art2';
:as_reader
select case when min(status::text) = 'rejected' and min(moderation_note) like 'Removed after a report%' then 'PASS author sees own rejected comment with note' else 'FAIL' end from public.get_article_comments(:'art2') where is_mine;
:as_anon
select case when count(*) filter (where moderation_note is not null) = 0 then 'PASS notes never public' else 'FAIL' end from public.get_article_comments(:'art2');
:as_reader
insert into public.comments (article_id, body) values (:'art2', 'Spam 1'), (:'art2', 'Spam 2'), (:'art2', 'Spam 3');
\echo 'expect error: posting too quickly'
insert into public.comments (article_id, body) values (:'art2', 'Spam 4'), (:'art2', 'Spam 5');
reset role;

\echo '── 16. Phase 9: change requests'
:as_alice
\echo 'expect error: withdrawn paper takes no requests'
insert into public.change_requests (article_id, type, reason) values (:'art', 'correction', 'Another fix please, details below.');
insert into public.change_requests (article_id, type, reason) values (:'art2', 'withdrawal', 'We found a calculation error in Table 3.');
\echo 'expect error: one open request per paper'
insert into public.change_requests (article_id, type, reason, proposed_changes) values (:'art2', 'correction', 'Fix a typo in the abstract.', 'Abstract line 2: "there" → "their".');
delete from public.change_requests where article_id = :'art2' and status = 'pending';
select case when count(*) = 0 then 'PASS author cancels own pending request' else 'FAIL cancel' end from public.change_requests where article_id = :'art2';
\echo 'expect error: correction must describe the change'
insert into public.change_requests (article_id, type, reason) values (:'art2', 'correction', 'Please fix the abstract typo.');
insert into public.change_requests (article_id, type, reason, proposed_changes) values (:'art2', 'correction', '  Typo in the abstract.  ', 'Abstract line 2: "there" → "their".');
select id as cr2 from public.change_requests where article_id = :'art2' \gset
select case when reason = 'Typo in the abstract.' then 'PASS reason trimmed' else 'FAIL trim' end from public.change_requests where id = :'cr2';
:as_reader
select case when count(*) = 0 then 'PASS others cannot read change requests' else 'FAIL' end from public.change_requests;
\echo 'expect error: readers cannot open the queue'
select count(*) from public.change_request_queue('pending');
:as_editor
select case when count(*) = 1 and min(requester_email) = 'alice@uni.edu' and min(article_title) = 'Typesetting test article' then 'PASS editor queue: pending with requester + paper' else 'FAIL queue' end from public.change_request_queue('pending');
select case when pending = 1 and in_progress = 0 then 'PASS change request counts' else 'FAIL counts' end from public.change_request_counts();
select public.decide_change_request(:'cr2', true, 'Approved — we will fix it.');
select public.start_correction(:'cr2') as v4 \gset
select case when count(*) = 1 and min(draft_version) = 2 and not bool_or(draft_published) then 'PASS in-progress shows the correction draft' else 'FAIL in progress' end from public.change_request_queue('in_progress');
update public.submission_versions set abstract = 'An abstract long enough to pass the submission checks for their second manuscript.' where id = :'v4';
select public.set_version_body(:'v4', '<h2>Introduction</h2><p>Corrected typeset text.</p>', 'Ref 1.');
update public.articles set final_pdf_path = :'art2' || '/final-1.pdf' where id = :'art2';
:as_anon
select case when abstract like '%for this second%' then 'PASS draft correction not public yet' else 'FAIL draft leak' end from public.articles a join public.submission_versions v on v.id = a.version_id where a.id = :'art2';
:as_editor
select case when public.publish_correction(:'cr2') = :'art2' || '/final-1.pdf' then 'PASS publish returns the outdated PDF path' else 'FAIL pdf path' end;
select case when final_pdf_path is null then 'PASS outdated final PDF cleared' else 'FAIL pdf' end from public.articles where id = :'art2';
:as_anon
select case when v.abstract like '%their second%' and v.version = 2 then 'PASS corrected version public' else 'FAIL' end from public.articles a join public.submission_versions v on v.id = a.version_id where a.id = :'art2';
select case when count(*) = 2 then 'PASS both versions in public history' else 'FAIL history ' || count(*) end from public.submission_versions v join public.articles a on a.submission_id = v.submission_id where a.id = :'art2' and v.published_at is not null;
:as_alice
select case when status = 'completed' and decision_note like 'Approved%' then 'PASS requester sees outcome + note' else 'FAIL' end from public.change_requests where id = :'cr2';
insert into public.change_requests (article_id, type, reason, proposed_changes) values (:'art2', 'correction', 'Second typo in the methods.', 'Methods: "sampels" → "samples".');
select id as cr3 from public.change_requests where article_id = :'art2' and status = 'pending' \gset
:as_editor
select public.decide_change_request(:'cr3', true);
select public.start_correction(:'cr3') as v5 \gset
select public.discard_correction(:'cr3', 'Already fixed in the previous correction.');
select case when count(*) = 0 then 'PASS discarded draft deleted' else 'FAIL draft kept' end from public.submission_versions where id = :'v5';
select case when status = 'rejected' and decision_note like 'Already fixed%' then 'PASS discard marks request rejected with note' else 'FAIL discard' end from public.change_requests where id = :'cr3';
select case when v.version = 2 then 'PASS public version unchanged after discard' else 'FAIL' end from public.articles a join public.submission_versions v on v.id = a.version_id where a.id = :'art2';
reset role;

\echo '── 17. Phase 10: email outbox'
reset role;
insert into public.email_outbox (to_email, to_user, template, subject, body_html, body_text, dedupe_key, status)
values ('xia@uni.edu', :X, 'comment.approved', 'Your comment is live', '<p>x</p>', 'x', 'test:1', 'logged');
\echo 'expect error: duplicate notifications are refused by the dedupe key'
insert into public.email_outbox (to_email, template, subject, body_html, body_text, dedupe_key) values ('xia@uni.edu', 't', 's', 'h', 't', 'test:1');
:as_reader
select case when count(*) = 0 then 'PASS readers cannot read the email log' else 'FAIL' end from public.email_outbox;
\echo 'expect error: users cannot write to the email log'
insert into public.email_outbox (to_email, template, subject, body_html, body_text) values ('a@b.c', 't', 's', 'h', 't');
update public.profiles set notify_comments = false where id = :X;
select case when notify_comments = false then 'PASS user can opt out of comment emails' else 'FAIL' end from public.profiles where id = :X;
:as_editor
select case when count(*) = 1 then 'PASS editors read the email log' else 'FAIL' end from public.email_outbox;
:as_anon
\echo 'expect error: visitors cannot read the email log'
select count(*) from public.email_outbox;
reset role;

\echo '── 18. Phase 11: Crossref'
:as_editor
update public.articles set doi_deposited_at = now() where id = :'art2';
select case when doi_deposited_at is not null then 'PASS editors mark DOIs deposited' else 'FAIL' end from public.articles where id = :'art2';
insert into public.crossref_batches (batch_id, article_ids) values ('test-batch-1', array[:'art2']::uuid[]);
select case when count(*) = 1 and min(created_by::text) = 'aaaaaaaa-0000-0000-0000-000000000003' then 'PASS editor records a deposit batch' else 'FAIL batch' end from public.crossref_batches;
:as_alice
update public.articles set doi_deposited_at = null where id = :'art2';
select case when doi_deposited_at is not null then 'PASS authors cannot change deposit status' else 'FAIL' end from public.articles where id = :'art2';
select case when count(*) = 0 then 'PASS batches are editors-only' else 'FAIL' end from public.crossref_batches;
:as_anon
select case when count(*) = 1 then 'PASS deposit date readable publicly (articles are public)' else 'FAIL' end from public.articles where id = :'art2' and doi_deposited_at is not null;
reset role;

\echo '── 19. Public author pages & editorial board'
reset role;
select case when handle ~ '^alice-author-[0-9a-f]{6}$' then 'PASS handle generated from name' else 'FAIL handle ' || coalesce(handle, 'null') end from public.profiles where id = :A;
select case when public.slugify_name('Zoë Ångström-Ñúñez') = 'zoe-angstrom-nunez' then 'PASS slugify handles accents' else 'FAIL ' || public.slugify_name('Zoë Ångström-Ñúñez') end;
select handle as alice_handle from public.profiles where id = :A \gset
select handle as xia_handle from public.profiles where id = :X \gset
:as_alice
update public.profiles set bio = 'Sleep researcher.' where id = :A;
\echo 'expect error: users cannot seat themselves on the board'
update public.profiles set board_title = 'Editor-in-Chief' where id = :A;
:as_anon
select case when count(*) = 1 and min(bio) = 'Sleep researcher.' then 'PASS published author has a public page with bio' else 'FAIL author page' end from public.public_author(:'alice_handle');
select case when count(*) >= 1 then 'PASS author page lists papers' else 'FAIL papers' end from public.public_author_articles(:'alice_handle');
select case when count(*) = 0 then 'PASS reader without papers has no public page' else 'FAIL' end from public.public_author(:'xia_handle');
select case when bool_or(author_handle = :'alice_handle') then 'PASS article author list links the public page' else 'FAIL link' end from public.published_authors(:'pubv');
\echo 'expect error: no email column on public author'
select email from public.public_author(:'alice_handle');
:as_editor
\echo 'expect error: editors cannot change the board (admins only)'
select public.set_board_member(:X, 'Associate Editor');
reset role;
insert into public.user_roles (user_id, role) values (:E, 'admin');
:as_editor
select public.set_board_member(:X, 'Associate Editor', 2::smallint);
:as_anon
select case when count(*) = 1 and min(board_title) = 'Associate Editor' then 'PASS editorial board lists seated members' else 'FAIL board' end from public.editorial_board();
select case when count(*) = 1 then 'PASS board member gets a public page' else 'FAIL' end from public.public_author(:'xia_handle');
:as_alice
update public.profiles set public_profile = false where id = :A;
:as_anon
select case when count(*) = 0 then 'PASS opting out hides the author page' else 'FAIL opt-out' end from public.public_author(:'alice_handle');
select case when bool_and(author_handle is null) then 'PASS opted-out author not linked' else 'FAIL' end from public.published_authors(:'pubv');
reset role;
select case when public.slugify_name('Łukasz Wójcik ÿ') = 'lukasz-wojcik-y' and public.slugify_name('') = 'author' then 'PASS slugify maps every accent' else 'FAIL ' || public.slugify_name('Łukasz Wójcik ÿ') end;

\echo '── 20. Phase 12: automation'
reset role;
insert into public.newsletter_subscribers (email, status) values ('visitor@example.org', 'active');
insert into public.newsletter_subscribers (email, user_id, status) values ('xia@uni.edu', :X, 'active');
\echo 'expect error: emails are stored lower-case'
insert into public.newsletter_subscribers (email) values ('Mixed@Example.org');
:as_reader
select case when count(*) = 1 and min(email) = 'xia@uni.edu' then 'PASS members see only their own subscription' else 'FAIL subs ' || count(*) end from public.newsletter_subscribers;
\echo 'expect error: members cannot write subscriptions directly (server only)'
update public.newsletter_subscribers set frequency = 'monthly' where user_id = :X;
update public.profiles set notify_reminders = false, notify_announcements = false where id = :X;
select case when not notify_reminders and not notify_announcements then 'PASS members opt out of reminders/announcements' else 'FAIL' end from public.profiles where id = :X;
\echo 'expect error: readers cannot create campaigns'
insert into public.campaigns (name) values ('Spam');
:as_anon
\echo 'expect error: visitors cannot read subscribers'
select count(*) from public.newsletter_subscribers;
select case when value ? 'reviewer_days_before' then 'PASS automation settings seeded' else 'FAIL' end from public.site_settings where key = 'automation';
:as_editor
select case when count(*) = 2 then 'PASS editors see all subscribers' else 'FAIL' end from public.newsletter_subscribers;
insert into public.campaigns (name, subject, body, audience) values ('Call for papers', 'Call for papers: Volume 2', 'Submit by [date].', 'subscribers');
select case when count(*) = 1 and min(status) = 'draft' then 'PASS editor drafts a campaign' else 'FAIL' end from public.campaigns;
\echo 'expect error: campaign links must be https or site-relative'
insert into public.campaigns (name, cta_url) values ('Bad link', 'javascript:alert(1)');
reset role;
select case when kind = 'transactional' then 'PASS outbox rows default to transactional' else 'FAIL' end from public.email_outbox limit 1;
