INSERT INTO documents (collection, id, data)
VALUES (
  'users',
  'u_dr_shameh',
  '{
    "id": "u_dr_shameh",
    "name": "Dr.sameh",
    "title": "مدير الصيدليات والإدارة",
    "username": "Dr.sameh",
    "password": "drsameh101",
    "role": "admin",
    "active": true
  }'::jsonb
)
ON CONFLICT (collection, id)
DO UPDATE SET
  data = EXCLUDED.data,
  updated_at = NOW();
