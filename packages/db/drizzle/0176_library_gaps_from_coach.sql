-- Library additions: a bar muscle-up, a Lu raise, a GHD half-moon rotation and a dumbbell
-- reverse curl (4 shared movements with how-to text), told to the coach and not in the library.
-- Shared catalog only (user_id IS NULL). Existing rows are never overwritten.

INSERT INTO public.movements (
  user_id, slug, display_name, pattern, primary_region, secondary_regions,
  primary_muscles, secondary_muscles, equipment, is_compound, interference_cost,
  high_strain_tendon, bulletproof_roles, functional_roles, is_supported,
  eccentric_load_score, stim_to_fatigue_score, axial_load, stability, bilateral,
  body_weight_loaded, experience_min, experience_max, metadata
) VALUES (
  NULL, 'bar-muscle-up', 'Bar Muscle-Up', 'pull',
  'shoulder_scapular', '["elbow_forearm"]'::jsonb,
  '{lats,mid_back,triceps}'::public.muscle[], '{chest,biceps,front_delts,abs}'::public.muscle[], 'bar', true, 'low',
  false, '{}'::text[], '{compound_assistance,pull}'::text[], false,
  NULL, NULL, 'low', 'free', true,
  true, 3, 4, '{"cns_cost":"moderate","stim_fatigue_ratio":"moderate","emphasis":"pull-to-support-transition"}'::jsonb
)
ON CONFLICT (user_id, slug) DO NOTHING;

INSERT INTO public.movement_instructions (
  movement_id, summary, setup, steps, cues, common_mistakes, source, reviewed
)
SELECT
  id, 'Explosive pull from a hang that carries you over the bar into a straight-arm support.', 'Hang from a bar with an overhand grip, hands just outside your shoulders.',
  '["Pull explosively, driving your chest to the bar and your hips back.","Lean forward over the bar and turn your elbows over it in one smooth motion.","Press to straight arms on top, then lower under control."]'::jsonb,
  '["Pull the bar toward your hips.","Keep your elbows close through the turn-over."]'::jsonb,
  '["Letting the elbows flare wide as you turn over the bar."]'::jsonb,
  'seed-v1', false
FROM public.movements
WHERE user_id IS NULL AND slug = 'bar-muscle-up'
ON CONFLICT (movement_id) DO NOTHING;

INSERT INTO public.movements (
  user_id, slug, display_name, pattern, primary_region, secondary_regions,
  primary_muscles, secondary_muscles, equipment, is_compound, interference_cost,
  high_strain_tendon, bulletproof_roles, functional_roles, is_supported,
  eccentric_load_score, stim_to_fatigue_score, axial_load, stability, bilateral,
  body_weight_loaded, experience_min, experience_max, metadata
) VALUES (
  NULL, 'lu-raise', 'Lu Raise', 'isolation',
  'shoulder_scapular', '[]'::jsonb,
  '{side_delts,front_delts}'::public.muscle[], '{traps}'::public.muscle[], 'dumbbells', false, 'low',
  false, '{}'::text[], '{}'::text[], false,
  NULL, NULL, 'low', 'free', true,
  false, 1, 4, '{"stim_fatigue_ratio":"high"}'::jsonb
)
ON CONFLICT (user_id, slug) DO NOTHING;

INSERT INTO public.movement_instructions (
  movement_id, summary, setup, steps, cues, common_mistakes, source, reviewed
)
SELECT
  id, 'Dumbbell raise that carries on past shoulder height to overhead, working the side and front shoulders.', 'Stand with light dumbbells at your sides, palms facing in, feet hip-width.',
  '["Raise the dumbbells out to the sides to shoulder height.","Keep going, turning your palms up as the dumbbells rise overhead.","Lower along the same path under control."]'::jsonb,
  '["Light weight, smooth tempo.","Shoulders stay down, away from your ears."]'::jsonb,
  '["Shrugging and swinging to get the weights overhead."]'::jsonb,
  'seed-v1', false
FROM public.movements
WHERE user_id IS NULL AND slug = 'lu-raise'
ON CONFLICT (movement_id) DO NOTHING;

INSERT INTO public.movements (
  user_id, slug, display_name, pattern, primary_region, secondary_regions,
  primary_muscles, secondary_muscles, equipment, is_compound, interference_cost,
  high_strain_tendon, bulletproof_roles, functional_roles, is_supported,
  eccentric_load_score, stim_to_fatigue_score, axial_load, stability, bilateral,
  body_weight_loaded, experience_min, experience_max, metadata
) VALUES (
  NULL, 'ghd-half-moon-rotation', 'GHD Half-Moon Rotation', 'isolation',
  'lumbar_trunk', '[]'::jsonb,
  '{obliques,abs}'::public.muscle[], '{lower_back,quads}'::public.muscle[], 'ghd-machine', false, 'low',
  false, '{}'::text[], '{}'::text[], false,
  NULL, NULL, 'low', 'free', true,
  false, 2, 4, '{"emphasis":"rotational-trunk"}'::jsonb
)
ON CONFLICT (user_id, slug) DO NOTHING;

INSERT INTO public.movement_instructions (
  movement_id, summary, setup, steps, cues, common_mistakes, source, reviewed
)
SELECT
  id, 'Trunk rotation on the GHD that sweeps your torso through an arc from side to side.', 'Lock your feet in the GHD with your hips on the pad and your torso held level, arms crossed over your chest.',
  '["Brace your abs and keep your legs and hips still.","Rotate your torso down toward one side in a smooth arc.","Sweep back through the middle and down to the other side."]'::jsonb,
  '["Turn from your ribs, not your arms.","Keep the arc smooth and controlled."]'::jsonb,
  '["Letting the hips shift on the pad as you rotate."]'::jsonb,
  'seed-v1', false
FROM public.movements
WHERE user_id IS NULL AND slug = 'ghd-half-moon-rotation'
ON CONFLICT (movement_id) DO NOTHING;

INSERT INTO public.movements (
  user_id, slug, display_name, pattern, primary_region, secondary_regions,
  primary_muscles, secondary_muscles, equipment, is_compound, interference_cost,
  high_strain_tendon, bulletproof_roles, functional_roles, is_supported,
  eccentric_load_score, stim_to_fatigue_score, axial_load, stability, bilateral,
  body_weight_loaded, experience_min, experience_max, metadata
) VALUES (
  NULL, 'reverse-curl-db', 'Reverse Curl (DB)', 'isolation',
  'elbow_forearm', '["shoulder_scapular"]'::jsonb,
  '{forearms,biceps}'::public.muscle[], '{}'::public.muscle[], 'dumbbells', false, 'low',
  false, '{}'::text[], '{}'::text[], false,
  NULL, NULL, 'low', 'free', true,
  false, 0, 4, '{"stim_fatigue_ratio":"high"}'::jsonb
)
ON CONFLICT (user_id, slug) DO NOTHING;

INSERT INTO public.movement_instructions (
  movement_id, summary, setup, steps, cues, common_mistakes, source, reviewed
)
SELECT
  id, 'Overhand curl with dumbbells that works the forearms and the outer side of the biceps.', 'Stand with dumbbells at your sides, palms facing down.',
  '["Curl the dumbbells up without letting your wrists bend back.","Pause at the top.","Lower slowly."]'::jsonb,
  '["Keep your elbows at your sides.","Wrists stay straight."]'::jsonb,
  '["Swinging the body to lift the weights."]'::jsonb,
  'seed-v1', false
FROM public.movements
WHERE user_id IS NULL AND slug = 'reverse-curl-db'
ON CONFLICT (movement_id) DO NOTHING;
