// The member roster — the collection every check-in validates against.
//
// Each test creates its own member and removes it afterwards, so the seeded
// roster stays the size the reports specs expect and these can run in any
// order. Assertions go to Firestore: the table showing a row proves React
// re-rendered, not that anything was stored.
import { test, expect, fx } from '../support/test.js';
import * as db from '../support/db.js';
import { SEED_PASSWORD, MEMBERS } from '../support/fixture-data.js';

/** A member nobody else in the suite will collide with. */
const newMember = (over = {}) => ({
  firstName: 'Wren',
  lastName: 'Tester',
  email: `wren.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.com`,
  ...over,
});

async function openMembers(loginPage, dashboard, who = 'admin@test.local') {
  await loginPage.signIn(who, SEED_PASSWORD);
  await dashboard.waitForLoad();
  await dashboard.openTab('members');
  await dashboard.membersSubtab('list').click();
}

test.describe('members roster', () => {
  test.skip(!fx, 'No emulator fixtures — run via npm run test:e2e:emulator.');

  const created = [];
  test.afterAll(async () => {
    for (const email of created) {
      for (const row of await db.where('members', 'email', email)) {
        await db.deleteDoc(`members/${row.id}`);
      }
      for (const row of await db.where('former_members', 'email', email)) {
        await db.deleteDoc(`former_members/${row.id}`);
      }
    }
    await db.clearTestData();
  });

  test('adds a member, normalising the email to lower case', async ({ page, loginPage, dashboard }) => {
    const member = newMember();
    created.push(member.email);
    await openMembers(loginPage, dashboard);

    await page.getByTestId('member-add-first').fill(member.firstName);
    await page.getByTestId('member-add-last').fill(member.lastName);
    await page.getByTestId('member-add-email').fill(member.email.toUpperCase());
    await page.getByTestId('member-add-submit').click();

    await expect.poll(async () => (await db.where('members', 'email', member.email)).length,
      { message: 'the member was not written' }).toBe(1);

    const [stored] = await db.where('members', 'email', member.email);
    expect(stored.firstName).toBe(member.firstName);
    expect(stored.lastName).toBe(member.lastName);
    // The lowercase index fields are what findMember queries at check-in; a
    // member saved without them cannot be matched by anyone checking in.
    expect(stored.firstNameLower).toBe(member.firstName.toLowerCase());
    expect(stored.lastNameLower).toBe(member.lastName.toLowerCase());
  });

  test('refuses a second member with an email already on the roster', async ({ page, loginPage, dashboard }) => {
    const existing = MEMBERS[0];
    await openMembers(loginPage, dashboard);
    const before = (await db.all('members')).length;

    await page.getByTestId('member-add-first').fill('Impostor');
    await page.getByTestId('member-add-last').fill('Duplicate');
    await page.getByTestId('member-add-email').fill(existing.email);
    await page.getByTestId('member-add-submit').click();

    await expect(page.getByTestId('member-add-error')).toHaveText('A member with this email already exists.');
    expect(await db.all('members')).toHaveLength(before);
  });

  test('refuses a member with any field blank', async ({ page, loginPage, dashboard }) => {
    await openMembers(loginPage, dashboard);
    const before = (await db.all('members')).length;

    await page.getByTestId('member-add-first').fill('OnlyAFirstName');
    await page.getByTestId('member-add-submit').click();

    await expect(page.getByTestId('member-add-error')).toHaveText('All fields are required.');
    expect(await db.all('members')).toHaveLength(before);
  });

  test('caps a stored name at 100 characters', async ({ page, loginPage, dashboard }) => {
    // addMember slices to 100. The input has no maxLength here, so this is the
    // data layer's cap rather than the browser's.
    const member = newMember({ firstName: 'W'.repeat(150) });
    created.push(member.email);
    await openMembers(loginPage, dashboard);

    await page.getByTestId('member-add-first').fill(member.firstName);
    await page.getByTestId('member-add-last').fill(member.lastName);
    await page.getByTestId('member-add-email').fill(member.email);
    await page.getByTestId('member-add-submit').click();

    await expect.poll(async () => (await db.where('members', 'email', member.email)).length).toBe(1);
    const [stored] = await db.where('members', 'email', member.email);
    expect(stored.firstName).toHaveLength(100);
  });

  test('edits a member and rewrites its lowercase index fields', async ({ page, loginPage, dashboard }) => {
    const member = newMember();
    created.push(member.email);
    const ref = await db.db.collection('members').add({
      ...member,
      firstNameLower: member.firstName.toLowerCase(),
      lastNameLower: member.lastName.toLowerCase(),
    });
    await openMembers(loginPage, dashboard);

    await page.getByTestId(`member-edit-${ref.id}`).click();
    await page.getByTestId('member-edit-first').fill('Renamed');
    await page.getByTestId('member-edit-save').click();

    await expect.poll(async () => (await db.getDoc(`members/${ref.id}`)).firstName,
      { message: 'the edit never reached Firestore' }).toBe('Renamed');
    const stored = await db.getDoc(`members/${ref.id}`);
    expect(stored.firstNameLower, 'the search index was left on the old name').toBe('renamed');
  });

  test('refuses an edit that empties a required field', async ({ page, loginPage, dashboard }) => {
    const member = newMember();
    created.push(member.email);
    const ref = await db.db.collection('members').add({
      ...member,
      firstNameLower: member.firstName.toLowerCase(),
      lastNameLower: member.lastName.toLowerCase(),
    });
    await openMembers(loginPage, dashboard);

    await page.getByTestId(`member-edit-${ref.id}`).click();
    await page.getByTestId('member-edit-first').fill('');
    await page.getByTestId('member-edit-save').click();

    await expect(page.getByTestId('member-edit-error')).toBeVisible();
    expect((await db.getDoc(`members/${ref.id}`)).firstName).toBe(member.firstName);
  });

  test('removing a member moves them to Former Members, keeping their record', async ({ page, loginPage, dashboard }) => {
    const member = newMember();
    created.push(member.email);
    const ref = await db.db.collection('members').add({
      ...member,
      firstNameLower: member.firstName.toLowerCase(),
      lastNameLower: member.lastName.toLowerCase(),
    });
    await openMembers(loginPage, dashboard);

    await page.getByTestId(`member-remove-${ref.id}`).click();
    await page.getByTestId('confirm-accept').click();

    await expect.poll(async () => db.getDoc(`members/${ref.id}`),
      { message: 'the member was not removed from the roster' }).toBeNull();

    // Removed, not destroyed: the former_members copy keeps the same id and a
    // removal timestamp, which is what makes a restore possible.
    const former = await db.getDoc(`former_members/${ref.id}`);
    expect(former, 'the member was deleted outright instead of archived').not.toBeNull();
    expect(former.email).toBe(member.email);
    expect(typeof former.removedAt).toBe('number');
  });

  test('removing a member leaves their attendance records untouched', async ({ page, loginPage, dashboard }) => {
    // Attendance is the historical record. A member leaving must not rewrite
    // what the congregation did last month.
    const member = newMember();
    created.push(member.email);
    const ref = await db.db.collection('members').add({
      ...member,
      firstNameLower: member.firstName.toLowerCase(),
      lastNameLower: member.lastName.toLowerCase(),
    });
    await db.setDoc(`records/spec-orphan__${member.email.replace(/@/g, '_at_').replace(/\./g, '_dot_')}`, {
      sessionId: 'spec-orphan', weekStart: fx.weekStart, firstName: member.firstName,
      lastName: member.lastName, email: member.email, timestamp: Date.now(),
    });
    await openMembers(loginPage, dashboard);

    await page.getByTestId(`member-remove-${ref.id}`).click();
    await page.getByTestId('confirm-accept').click();
    await expect.poll(async () => db.getDoc(`members/${ref.id}`)).toBeNull();

    expect(await db.recordCountForSession('spec-orphan'),
      'removing a member destroyed their attendance history').toBe(1);
  });

  test('restores a former member back onto the roster', async ({ page, loginPage, dashboard }) => {
    const member = newMember();
    created.push(member.email);
    const id = `spec-former-${Date.now()}`;
    await db.setDoc(`former_members/${id}`, {
      ...member,
      firstNameLower: member.firstName.toLowerCase(),
      lastNameLower: member.lastName.toLowerCase(),
      removedAt: Date.now(),
      resignedOn: '2026-09-13',
      note: 'Resignation letter received.',
    });

    await loginPage.signIn('admin@test.local', SEED_PASSWORD);
    await dashboard.waitForLoad();
    await dashboard.openTab('members');
    await dashboard.membersSubtab('former').click();

    await page.getByTestId(`former-restore-${id}`).click();
    await page.getByTestId('confirm-accept').click();

    await expect.poll(async () => db.getDoc(`members/${id}`),
      { message: 'the restore never reached the roster' }).not.toBeNull();
    expect(await db.getDoc(`former_members/${id}`), 'the archive copy was left behind').toBeNull();
    // removedAt belongs to the archive and must not follow them back, and
    // neither do the resignation details: a roster entry annotated "resigned"
    // is wrong about someone who is standing in the room.
    const restored = await db.getDoc(`members/${id}`);
    expect(restored).not.toHaveProperty('removedAt');
    expect(restored).not.toHaveProperty('resignedOn');
    expect(restored).not.toHaveProperty('note');

    // But the archive doc is deleted here, so the log entry is the only place
    // the departure survives. Losing it silently is what this guards against.
    await expect.poll(async () => {
      const logs = await db.logEntries('member_restored');
      return logs.find((l) => (l.details ?? '').includes(member.email))?.details ?? null;
    }, { message: 'the restore was not logged' }).toContain('resigned 2026-09-13');

    const logs = await db.logEntries('member_restored');
    expect(logs.find((l) => (l.details ?? '').includes(member.email)).details)
      .toContain('Resignation letter received.');
  });

  test('records a resignation date and note on a former member', async ({ page, loginPage, dashboard }) => {
    const member = newMember();
    const id = `spec-former-note-${Date.now()}`;
    await db.setDoc(`former_members/${id}`, { ...member, removedAt: Date.now() });

    await loginPage.signIn('admin@test.local', SEED_PASSWORD);
    await dashboard.waitForLoad();
    await dashboard.openTab('members');
    await dashboard.membersSubtab('former').click();

    await page.getByTestId(`former-note-${id}`).click();
    await page.getByTestId('former-note-date').fill('2026-09-13');
    await page.getByTestId('former-note-text').fill('Resignation letter received.');
    await page.getByTestId('former-note-save').click();

    await expect.poll(async () => (await db.getDoc(`former_members/${id}`))?.resignedOn,
      { message: 'the resignation date never reached Firestore' }).toBe('2026-09-13');
    const saved = await db.getDoc(`former_members/${id}`);
    expect(saved.note).toBe('Resignation letter received.');
    // The note is an annotation, not a rewrite — the archived profile stays intact.
    expect(saved.email).toBe(member.email);
    await expect(page.getByTestId(`former-row-${id}`)).toContainText('2026-09-13');
  });

  test('deletes a former member permanently', async ({ page, loginPage, dashboard }) => {
    const member = newMember();
    const id = `spec-former-del-${Date.now()}`;
    await db.setDoc(`former_members/${id}`, { ...member, removedAt: Date.now() });

    await loginPage.signIn('admin@test.local', SEED_PASSWORD);
    await dashboard.waitForLoad();
    await dashboard.openTab('members');
    await dashboard.membersSubtab('former').click();

    await page.getByTestId(`former-delete-${id}`).click();
    await page.getByTestId('confirm-accept').click();

    await expect.poll(async () => db.getDoc(`former_members/${id}`)).toBeNull();
    // Permanent means permanent — it must not reappear on the roster.
    expect(await db.getDoc(`members/${id}`)).toBeNull();
  });

  test('filters the table by the search box without touching the data', async ({ page, loginPage, dashboard }) => {
    await openMembers(loginPage, dashboard);
    const before = (await db.all('members')).length;

    const target = MEMBERS[2];
    await page.getByTestId('member-search').fill(target.lastName);

    await expect(page.getByTestId(`member-row-seed-member-2`)).toBeVisible();
    await expect(page.getByTestId(`member-row-seed-member-0`)).toHaveCount(0);
    // Filtering is a view concern; nothing may be removed by it.
    expect(await db.all('members')).toHaveLength(before);
  });

  test('imports a CSV, skipping rows already on the roster', async ({ page, loginPage, dashboard }) => {
    const a = newMember({ firstName: 'Csv', lastName: 'One' });
    const b = newMember({ firstName: 'Csv', lastName: 'Two' });
    created.push(a.email, b.email);
    const existing = MEMBERS[0];

    await openMembers(loginPage, dashboard);
    const before = (await db.all('members')).length;

    await page.getByTestId('members-open-csv').click();
    await page.getByTestId('members-csv-text').fill(
      `${a.firstName},${a.lastName},${a.email}\n`
      + `${b.firstName},${b.lastName},${b.email}\n`
      + `${existing.firstName},${existing.lastName},${existing.email}\n`,
    );
    await page.getByTestId('members-csv-import').click();

    await expect(page.getByTestId('members-csv-success')).toBeVisible();
    await expect.poll(async () => (await db.all('members')).length,
      { message: 'the import added the wrong number of members' }).toBe(before + 2);

    // The two new ones landed with their index fields; the duplicate did not
    // create a second copy.
    const [storedA] = await db.where('members', 'email', a.email);
    expect(storedA.firstNameLower).toBe('csv');
    expect(await db.where('members', 'email', existing.email)).toHaveLength(1);
  });

  test('refuses a CSV with no usable rows', async ({ page, loginPage, dashboard }) => {
    await openMembers(loginPage, dashboard);
    const before = (await db.all('members')).length;

    await page.getByTestId('members-open-csv').click();
    await page.getByTestId('members-csv-text').fill('this is not,a member row\n\n');
    await page.getByTestId('members-csv-import').click();

    await expect(page.getByTestId('members-csv-error')).toContainText('No valid rows');
    expect(await db.all('members')).toHaveLength(before);
  });

  test('a manager can edit the roster; a counter cannot reach it at all', async ({ page, loginPage, dashboard }) => {
    // MembersTab gates removal on role, and TABS_BY_ROLE gates the tab itself.
    await openMembers(loginPage, dashboard, 'manager@test.local');
    await expect(page.getByTestId('member-add-first')).toBeVisible();

    await dashboard.signOut.click();
    await expect(page.getByTestId('login-email')).toBeVisible();

    await loginPage.signIn('counter@test.local', SEED_PASSWORD);
    await dashboard.waitForLoad();
    await expect(dashboard.tab('members')).toHaveCount(0);
  });
});
