# Sandarbha Firestore Security Specification (Phase 0)

## Data Invariants
1. User profiles (`/users/{userId}`) contain PII (`email`, `displayName`) and are readable/writable strictly by the verified owner (`request.auth.uid == userId` and `email_verified == true`) or a verified admin.
2. Learner quiz attempts (`/users/{userId}/attempts/{attemptId}`) cannot exist without an existing parent `/users/{userId}` document (`exists(...)` Master Gate) and must bind `userId == request.auth.uid`.
3. Attempts are immutable once created (`allow update: if false`), and only the owner can create, list, or delete their own attempts.
4. Admin role (`isAdmin()`) requires `email_verified == true` and an email strictly matching the authorized admin allowlist (`tapasvyoma@gmail.com`, `tapas.vyoma@gmail.com`, or `tapaskhanra1998@gmail.com`). Clients cannot self-assign admin status in `/users/{userId}` or `/admins/{adminId}`.
5. Processed dataset snapshots (`/admin_snapshots/{snapshotId}`) are readable, creatable, and deletable exclusively by verified allowlisted admins (`isAdmin()`), never by regular learners or unauthenticated requests.
6. Word and example-sentence corrections (`/word_corrections/{correctionId}`) may only be created by verified signed-in users with `submittedByUid == request.auth.uid`, `submittedByEmail == request.auth.token.email`, and `status == 'pending'`, whether `targetType` is `'meaning'` or `'sentence_mcq'`. Read access is strictly isolated to the original submitter (`submittedByUid == request.auth.uid`) or a verified admin (`isAdmin()`). Only verified admins (`isAdmin()`) may update (accept, edit, or reject, recording `reviewedByUid == request.auth.uid` and `reviewedByEmail == request.auth.token.email`) or delete corrections.
7. Shared editorial overrides (`/editorial_overrides/{overrideId}`) record `updatedBy == request.auth.uid` and optional `reviewerEmail == request.auth.token.email` strictly under verified admin writes (`isAdmin()`).

## Adversarial Test Cases ("Dirty Dozen" Rejections)
1. Unauthenticated read/write to `/users/u1` -> `PERMISSION_DENIED`
2. Unverified email (`email_verified: false`) pretending to be `tapasvyoma@gmail.com` or `tapaskhanra1998@gmail.com` -> `PERMISSION_DENIED`
3. User `u1` reading `/users/u2` (PII cross-read) -> `PERMISSION_DENIED`
4. User `u1` creating `/users/u1` with shadow key `isAdmin: true` -> `PERMISSION_DENIED`
5. User `u1` updating `createdAt` or `uid` on `/users/u1` -> `PERMISSION_DENIED`
6. User `u1` creating `/users/u1` with client-forged `createdAt` != `request.time` -> `PERMISSION_DENIED`
7. User `u1` creating an attempt with `userId: "u2"` -> `PERMISSION_DENIED`
8. User `u1` creating an attempt without parent `/users/u1` document -> `PERMISSION_DENIED`
9. User `u1` creating an attempt with `selected_index: 9` (out of 0..3 range) -> `PERMISSION_DENIED`
10. User `u1` injecting an oversized 500-char `mcq_id` or invalid regex ID -> `PERMISSION_DENIED`
11. User `u1` updating an existing attempt -> `PERMISSION_DENIED`
12. Non-admin `u1` writing to `/admins/u1` -> `PERMISSION_DENIED`
13. Non-admin `u1` reading or writing `/admin_snapshots/s1` -> `PERMISSION_DENIED`
14. User `u1` creating `/word_corrections/c1` with `status: 'accepted'` or `submittedByUid: 'u2'` -> `PERMISSION_DENIED`
15. Non-admin `u1` updating `/word_corrections/c1` to accept their own correction or reading `u2`'s correction -> `PERMISSION_DENIED`


