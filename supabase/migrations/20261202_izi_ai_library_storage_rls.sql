-- ============================================================================
-- Izi AI — Supabase Storage RLS Policies for Firebase Third-Party Auth
-- ============================================================================
-- Execute this SQL in:
--   Supabase Dashboard -> SQL Editor -> New Query -> Run
--
-- Prerequisites in Supabase & Firebase:
--   1. Supabase Dashboard -> Authentication -> Sign In / Providers ->
--      Third-Party Auth -> Add Provider -> Firebase
--      Firebase Project ID: gen-lang-client-0381242374
--   2. Firebase ID Tokens must contain the custom claim:
--        { "role": "authenticated" }
--      (Required by Supabase Third-Party Auth + Postgres `TO authenticated` RLS)
--   3. Storage path format enforced by app & policies:
--        {firebaseUid}/{libraryItemId}/{safeFileName}
-- ============================================================================

-- Ensure private bucket `izi-ai-library` remains PRIVATE with 50 MB limit (52,428,800 bytes)
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('izi-ai-library', 'izi-ai-library', false, 52428800)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 52428800;

-- Remove previous versions if re-running migration
DROP POLICY IF EXISTS "izi_ai_library_firebase_select" ON storage.objects;
DROP POLICY IF EXISTS "izi_ai_library_firebase_insert" ON storage.objects;
DROP POLICY IF EXISTS "izi_ai_library_firebase_update" ON storage.objects;
DROP POLICY IF EXISTS "izi_ai_library_firebase_delete" ON storage.objects;

-- 1. SELECT (Download, List, Create Signed URL) — strictly scoped to owner's Firebase UID folder
CREATE POLICY "izi_ai_library_firebase_select"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'izi-ai-library'
  AND (auth.jwt() ->> 'role') = 'authenticated'
  AND (auth.jwt() ->> 'aud') = 'gen-lang-client-0381242374'
  AND (auth.jwt() ->> 'iss') = 'https://securetoken.google.com/gen-lang-client-0381242374'
  AND coalesce(auth.jwt() ->> 'sub', '') <> ''
  AND position('..' in name) = 0
  AND (storage.foldername(name))[1] = (auth.jwt() ->> 'sub')
  AND coalesce((storage.foldername(name))[2], '') <> ''
);

-- 2. INSERT (Upload original file) — strictly scoped to owner's Firebase UID folder
CREATE POLICY "izi_ai_library_firebase_insert"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'izi-ai-library'
  AND (auth.jwt() ->> 'role') = 'authenticated'
  AND (auth.jwt() ->> 'aud') = 'gen-lang-client-0381242374'
  AND (auth.jwt() ->> 'iss') = 'https://securetoken.google.com/gen-lang-client-0381242374'
  AND coalesce(auth.jwt() ->> 'sub', '') <> ''
  AND position('..' in name) = 0
  AND (storage.foldername(name))[1] = (auth.jwt() ->> 'sub')
  AND coalesce((storage.foldername(name))[2], '') <> ''
);

-- 3. UPDATE (Upsert / overwrite existing file) — strictly scoped to owner's Firebase UID folder
CREATE POLICY "izi_ai_library_firebase_update"
ON storage.objects
FOR UPDATE
TO authenticated
USING (
  bucket_id = 'izi-ai-library'
  AND (auth.jwt() ->> 'role') = 'authenticated'
  AND (auth.jwt() ->> 'aud') = 'gen-lang-client-0381242374'
  AND (auth.jwt() ->> 'iss') = 'https://securetoken.google.com/gen-lang-client-0381242374'
  AND coalesce(auth.jwt() ->> 'sub', '') <> ''
  AND position('..' in name) = 0
  AND (storage.foldername(name))[1] = (auth.jwt() ->> 'sub')
  AND coalesce((storage.foldername(name))[2], '') <> ''
)
WITH CHECK (
  bucket_id = 'izi-ai-library'
  AND (auth.jwt() ->> 'role') = 'authenticated'
  AND (auth.jwt() ->> 'aud') = 'gen-lang-client-0381242374'
  AND (auth.jwt() ->> 'iss') = 'https://securetoken.google.com/gen-lang-client-0381242374'
  AND coalesce(auth.jwt() ->> 'sub', '') <> ''
  AND position('..' in name) = 0
  AND (storage.foldername(name))[1] = (auth.jwt() ->> 'sub')
  AND coalesce((storage.foldername(name))[2], '') <> ''
);

-- 4. DELETE (Remove file) — strictly scoped to owner's Firebase UID folder
CREATE POLICY "izi_ai_library_firebase_delete"
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'izi-ai-library'
  AND (auth.jwt() ->> 'role') = 'authenticated'
  AND (auth.jwt() ->> 'aud') = 'gen-lang-client-0381242374'
  AND (auth.jwt() ->> 'iss') = 'https://securetoken.google.com/gen-lang-client-0381242374'
  AND coalesce(auth.jwt() ->> 'sub', '') <> ''
  AND position('..' in name) = 0
  AND (storage.foldername(name))[1] = (auth.jwt() ->> 'sub')
  AND coalesce((storage.foldername(name))[2], '') <> ''
);
