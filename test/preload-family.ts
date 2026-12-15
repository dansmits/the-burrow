/**
 * Every test reads the tracked demo family (data/family.json), whoever runs it.
 *
 * The seed prefers a house's own data/family.local.json (gitignored, with the
 * real family's names), so on a machine that has one, every test that seeds
 * users and looks a person up by a demo name ("Sam", "Alex") failed. A test
 * that is about choosing the family file sets or clears BURROW_FAMILY_CONFIG
 * itself and puts it back, so it still sees what it means to.
 */
import { join } from 'node:path';

if (!process.env.BURROW_FAMILY_CONFIG?.trim()) {
  process.env.BURROW_FAMILY_CONFIG = join(import.meta.dir, '..', 'data', 'family.json');
}
