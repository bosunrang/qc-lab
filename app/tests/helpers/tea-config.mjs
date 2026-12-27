import { teaConfigVersion } from '../../../app-dist/main/domain/target-version.js';

export function teaVersion(db, id) {
  return teaConfigVersion(db.prepare('SELECT * FROM tests WHERE id=?').get(id));
}
