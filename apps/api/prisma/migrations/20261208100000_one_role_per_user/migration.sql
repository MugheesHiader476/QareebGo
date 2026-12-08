-- D-082 / D-089: one phone number = one account = exactly ONE account type (buyer, shop owner or
-- rider). users.phone_e164 is unique (one account per number, whatever the role); this trigger makes
-- the database refuse a SECOND role on an account, so no code path can turn a buyer into a rider too.
--
-- Hand-written (Prisma cannot express triggers). It does NOT touch existing rows: development data
-- from before D-082 may hold accounts with two roles; they are listed by
--   SELECT user_id FROM user_roles GROUP BY user_id HAVING count(*) > 1;
-- and must be resolved by a person (docs/runbooks), never silently deleted or merged.

CREATE OR REPLACE FUNCTION user_roles_one_per_user() RETURNS trigger AS $$
BEGIN
  -- Serialise role changes per account (two parallel inserts cannot both pass the check).
  PERFORM 1 FROM users WHERE id = NEW.user_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM user_roles WHERE user_id = NEW.user_id AND role <> NEW.role) THEN
    RAISE EXCEPTION 'account % already has another account type (D-082)', NEW.user_id
      USING ERRCODE = 'unique_violation', CONSTRAINT = 'user_roles_one_per_user';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER user_roles_one_per_user
  BEFORE INSERT OR UPDATE OF role, user_id ON user_roles
  FOR EACH ROW EXECUTE FUNCTION user_roles_one_per_user();
