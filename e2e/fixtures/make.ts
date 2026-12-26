// Draws the pictures the tests use, so that no real photo is ever in the repository: npx tsx e2e/fixtures/make.ts
import { writeFileSync } from 'node:fs';
import { garagePicture, shelfPicture } from '../../apps/server/src/sample';

writeFileSync(new URL('shelf.jpg', import.meta.url), await shelfPicture());
writeFileSync(new URL('room.jpg', import.meta.url), await garagePicture());
