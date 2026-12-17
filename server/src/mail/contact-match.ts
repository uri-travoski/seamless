/** Exact, case-insensitive participant match for queries with messages aliased as m. */
export const CONTACT_PARTICIPANT_MATCH = `(lower(m.from_addr) = ANY(?::text[]) OR EXISTS (
  SELECT 1 FROM jsonb_array_elements(
    (CASE WHEN m.to_json IS JSON ARRAY THEN m.to_json::jsonb ELSE '[]'::jsonb END) ||
    (CASE WHEN m.cc_json IS JSON ARRAY THEN m.cc_json::jsonb ELSE '[]'::jsonb END)
  ) AS recipient WHERE lower(recipient->>'email') = ANY(?::text[])
))`;
