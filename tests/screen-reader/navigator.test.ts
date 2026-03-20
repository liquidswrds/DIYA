import { VirtualCursor } from '../../src/screen-reader/virtual-cursor';
import { ScreenReaderNavigator } from '../../src/screen-reader/navigator';
import type { LinearNode } from '../../src/screen-reader/linearizer';

// Helper to create LinearNode concisely
function ln(role: string, name: string, opts?: Partial<LinearNode>): LinearNode {
  return { role, name, depth: 0, parentRole: null, ...opts };
}

// A rich sample page with headings, landmarks, links, buttons, form fields, tables
function richPage(): LinearNode[] {
  return [
    ln('RootWebArea', 'Test Page', { depth: 0 }),
    ln('banner', 'Site Header', { depth: 1, parentRole: 'RootWebArea' }),
    ln('heading', 'My Site', { depth: 2, parentRole: 'banner', level: 1 }),
    ln('navigation', 'Main Nav', { depth: 1, parentRole: 'RootWebArea' }),
    ln('link', 'Home', { depth: 2, parentRole: 'navigation' }),
    ln('link', 'About', { depth: 2, parentRole: 'navigation' }),
    ln('main', 'Main Content', { depth: 1, parentRole: 'RootWebArea' }),
    ln('heading', 'Welcome', { depth: 2, parentRole: 'main', level: 2 }),
    ln('paragraph', 'Intro text', { depth: 2, parentRole: 'main' }),
    ln('textbox', 'Search', { depth: 2, parentRole: 'main' }),
    ln('button', 'Go', { depth: 2, parentRole: 'main' }),
    ln('heading', 'Results', { depth: 2, parentRole: 'main', level: 3 }),
    ln('table', 'Data Table', { depth: 2, parentRole: 'main' }),
    ln('checkbox', 'Agree', { depth: 2, parentRole: 'main' }),
    ln('radio', 'Option A', { depth: 2, parentRole: 'main' }),
    ln('combobox', 'Sort', { depth: 2, parentRole: 'main' }),
    ln('link', 'More info', { depth: 2, parentRole: 'main' }),
    ln('contentinfo', 'Footer', { depth: 1, parentRole: 'RootWebArea' }),
    ln('link', 'Contact', { depth: 2, parentRole: 'contentinfo' }),
  ];
}

function createNavigator(nodes: LinearNode[]): ScreenReaderNavigator {
  const cursor = new VirtualCursor(nodes);
  return new ScreenReaderNavigator(cursor, nodes);
}

// --- Heading navigation ---

describe('ScreenReaderNavigator – heading navigation', () => {
  test('moveToNextHeading() finds next heading, skipping non-headings', () => {
    const nav = createNavigator(richPage());
    const h = nav.moveToNextHeading();
    expect(h).not.toBeNull();
    expect(h!.role).toBe('heading');
    expect(h!.name).toBe('My Site');
  });

  test('moveToNextHeading() finds successive headings', () => {
    const nav = createNavigator(richPage());
    const h1 = nav.moveToNextHeading();
    expect(h1!.name).toBe('My Site');
    const h2 = nav.moveToNextHeading();
    expect(h2!.name).toBe('Welcome');
    const h3 = nav.moveToNextHeading();
    expect(h3!.name).toBe('Results');
    const h4 = nav.moveToNextHeading();
    expect(h4).toBeNull();
  });

  test('moveToPreviousHeading() finds previous heading', () => {
    const nodes = richPage();
    const cursor = new VirtualCursor(nodes);
    const nav = new ScreenReaderNavigator(cursor, nodes);
    // Move cursor to the end
    cursor.moveTo(nodes.length - 1);
    const h = nav.moveToPreviousHeading();
    expect(h).not.toBeNull();
    expect(h!.name).toBe('Results');
  });

  test('moveToNextHeadingLevel() finds heading at specific level', () => {
    const nav = createNavigator(richPage());
    const h2 = nav.moveToNextHeadingLevel(2);
    expect(h2).not.toBeNull();
    expect(h2!.name).toBe('Welcome');
    expect(h2!.level).toBe(2);
  });

  test('moveToNextHeadingLevel() returns null when no heading at that level', () => {
    const nav = createNavigator(richPage());
    const h6 = nav.moveToNextHeadingLevel(6);
    expect(h6).toBeNull();
  });

  test('moveToPreviousHeadingLevel() finds previous heading at specific level', () => {
    const nodes = richPage();
    const cursor = new VirtualCursor(nodes);
    const nav = new ScreenReaderNavigator(cursor, nodes);
    cursor.moveTo(nodes.length - 1);
    const h1 = nav.moveToPreviousHeadingLevel(1);
    expect(h1).not.toBeNull();
    expect(h1!.name).toBe('My Site');
  });
});

// --- Landmark navigation ---

describe('ScreenReaderNavigator – landmark navigation', () => {
  test('moveToNextLandmark() identifies all always-landmark roles', () => {
    const nav = createNavigator(richPage());
    const l1 = nav.moveToNextLandmark();
    expect(l1!.role).toBe('banner');
    const l2 = nav.moveToNextLandmark();
    expect(l2!.role).toBe('navigation');
    const l3 = nav.moveToNextLandmark();
    expect(l3!.role).toBe('main');
    const l4 = nav.moveToNextLandmark();
    expect(l4!.role).toBe('contentinfo');
    const l5 = nav.moveToNextLandmark();
    expect(l5).toBeNull();
  });

  test('moveToNextLandmark() includes named form and region', () => {
    const nodes: LinearNode[] = [
      ln('RootWebArea', 'Page'),
      ln('form', 'Login', { depth: 1, parentRole: 'RootWebArea' }),
      ln('region', 'Sidebar', { depth: 1, parentRole: 'RootWebArea' }),
      ln('form', '', { depth: 1, parentRole: 'RootWebArea' }),
      ln('region', '', { depth: 1, parentRole: 'RootWebArea' }),
      ln('search', 'Search', { depth: 1, parentRole: 'RootWebArea' }),
    ];
    const nav = createNavigator(nodes);
    const l1 = nav.moveToNextLandmark();
    expect(l1!.role).toBe('form');
    expect(l1!.name).toBe('Login');
    const l2 = nav.moveToNextLandmark();
    expect(l2!.role).toBe('region');
    expect(l2!.name).toBe('Sidebar');
    // Unnamed form and region are skipped
    const l3 = nav.moveToNextLandmark();
    expect(l3!.role).toBe('search');
    const l4 = nav.moveToNextLandmark();
    expect(l4).toBeNull();
  });

  test('moveToPreviousLandmark() navigates backward', () => {
    const nodes = richPage();
    const cursor = new VirtualCursor(nodes);
    const nav = new ScreenReaderNavigator(cursor, nodes);
    cursor.moveTo(nodes.length - 1);
    const l = nav.moveToPreviousLandmark();
    expect(l!.role).toBe('contentinfo');
  });

  test('complementary role is recognized as a landmark', () => {
    const nodes: LinearNode[] = [
      ln('RootWebArea', 'Page'),
      ln('complementary', 'Related', { depth: 1, parentRole: 'RootWebArea' }),
    ];
    const nav = createNavigator(nodes);
    const l = nav.moveToNextLandmark();
    expect(l!.role).toBe('complementary');
  });
});

// --- Link navigation ---

describe('ScreenReaderNavigator – link navigation', () => {
  test('moveToNextLink() finds successive links', () => {
    const nav = createNavigator(richPage());
    const l1 = nav.moveToNextLink();
    expect(l1!.name).toBe('Home');
    const l2 = nav.moveToNextLink();
    expect(l2!.name).toBe('About');
    const l3 = nav.moveToNextLink();
    expect(l3!.name).toBe('More info');
    const l4 = nav.moveToNextLink();
    expect(l4!.name).toBe('Contact');
    const l5 = nav.moveToNextLink();
    expect(l5).toBeNull();
  });

  test('moveToPreviousLink() navigates backward', () => {
    const nodes = richPage();
    const cursor = new VirtualCursor(nodes);
    const nav = new ScreenReaderNavigator(cursor, nodes);
    cursor.moveTo(nodes.length - 1);
    const l = nav.moveToPreviousLink();
    expect(l!.name).toBe('More info');
  });
});

// --- Button navigation ---

describe('ScreenReaderNavigator – button navigation', () => {
  test('moveToNextButton() finds buttons', () => {
    const nav = createNavigator(richPage());
    const b = nav.moveToNextButton();
    expect(b!.role).toBe('button');
    expect(b!.name).toBe('Go');
    const b2 = nav.moveToNextButton();
    expect(b2).toBeNull();
  });

  test('moveToPreviousButton() finds previous button', () => {
    const nodes = richPage();
    const cursor = new VirtualCursor(nodes);
    const nav = new ScreenReaderNavigator(cursor, nodes);
    cursor.moveTo(nodes.length - 1);
    const b = nav.moveToPreviousButton();
    expect(b!.name).toBe('Go');
  });
});

// --- Form field navigation ---

describe('ScreenReaderNavigator – form field navigation', () => {
  test('moveToNextFormField() finds textbox, checkbox, radio, combobox', () => {
    const nav = createNavigator(richPage());
    const f1 = nav.moveToNextFormField();
    expect(f1!.role).toBe('textbox');
    expect(f1!.name).toBe('Search');
    const f2 = nav.moveToNextFormField();
    expect(f2!.role).toBe('checkbox');
    const f3 = nav.moveToNextFormField();
    expect(f3!.role).toBe('radio');
    const f4 = nav.moveToNextFormField();
    expect(f4!.role).toBe('combobox');
    const f5 = nav.moveToNextFormField();
    expect(f5).toBeNull();
  });

  test('moveToNextFormField() also finds spinbutton, slider, searchbox, switch', () => {
    const nodes: LinearNode[] = [
      ln('RootWebArea', 'Page'),
      ln('spinbutton', 'Quantity', { depth: 1 }),
      ln('slider', 'Volume', { depth: 1 }),
      ln('searchbox', 'Search', { depth: 1 }),
      ln('switch', 'Dark mode', { depth: 1 }),
    ];
    const nav = createNavigator(nodes);
    expect(nav.moveToNextFormField()!.role).toBe('spinbutton');
    expect(nav.moveToNextFormField()!.role).toBe('slider');
    expect(nav.moveToNextFormField()!.role).toBe('searchbox');
    expect(nav.moveToNextFormField()!.role).toBe('switch');
    expect(nav.moveToNextFormField()).toBeNull();
  });

  test('moveToPreviousFormField() navigates backward', () => {
    const nodes = richPage();
    const cursor = new VirtualCursor(nodes);
    const nav = new ScreenReaderNavigator(cursor, nodes);
    cursor.moveTo(nodes.length - 1);
    const f = nav.moveToPreviousFormField();
    expect(f!.role).toBe('combobox');
  });
});

// --- Table navigation ---

describe('ScreenReaderNavigator – table navigation', () => {
  test('moveToNextTable() finds table', () => {
    const nav = createNavigator(richPage());
    const t = nav.moveToNextTable();
    expect(t!.role).toBe('table');
    expect(t!.name).toBe('Data Table');
    expect(nav.moveToNextTable()).toBeNull();
  });

  test('moveToNextTable() also finds grid', () => {
    const nodes: LinearNode[] = [
      ln('RootWebArea', 'Page'),
      ln('grid', 'Spreadsheet', { depth: 1 }),
    ];
    const nav = createNavigator(nodes);
    const t = nav.moveToNextTable();
    expect(t!.role).toBe('grid');
  });

  test('moveToPreviousTable() finds previous table', () => {
    const nodes = richPage();
    const cursor = new VirtualCursor(nodes);
    const nav = new ScreenReaderNavigator(cursor, nodes);
    cursor.moveTo(nodes.length - 1);
    const t = nav.moveToPreviousTable();
    expect(t!.role).toBe('table');
  });
});

// --- List methods ---

describe('ScreenReaderNavigator – list methods', () => {
  test('getHeadingList() returns all headings in reading order', () => {
    const nav = createNavigator(richPage());
    const headings = nav.getHeadingList();
    expect(headings).toHaveLength(3);
    expect(headings[0].name).toBe('My Site');
    expect(headings[1].name).toBe('Welcome');
    expect(headings[2].name).toBe('Results');
  });

  test('getHeadingList() does not move cursor', () => {
    const nodes = richPage();
    const cursor = new VirtualCursor(nodes);
    const nav = new ScreenReaderNavigator(cursor, nodes);
    const posBefore = cursor.position();
    nav.getHeadingList();
    expect(cursor.position()).toBe(posBefore);
  });

  test('getLandmarkList() returns all landmarks in reading order', () => {
    const nav = createNavigator(richPage());
    const landmarks = nav.getLandmarkList();
    expect(landmarks).toHaveLength(4);
    expect(landmarks.map((l) => l.role)).toEqual([
      'banner', 'navigation', 'main', 'contentinfo',
    ]);
  });

  test('getLandmarkList() does not move cursor', () => {
    const nodes = richPage();
    const cursor = new VirtualCursor(nodes);
    const nav = new ScreenReaderNavigator(cursor, nodes);
    cursor.moveTo(5);
    nav.getLandmarkList();
    expect(cursor.position()).toBe(5);
  });

  test('getLinkList() returns all links in reading order', () => {
    const nav = createNavigator(richPage());
    const links = nav.getLinkList();
    expect(links).toHaveLength(4);
    expect(links.map((l) => l.name)).toEqual(['Home', 'About', 'More info', 'Contact']);
  });

  test('getLinkList() does not move cursor', () => {
    const nodes = richPage();
    const cursor = new VirtualCursor(nodes);
    const nav = new ScreenReaderNavigator(cursor, nodes);
    nav.getLinkList();
    expect(cursor.position()).toBe(0);
  });
});

// --- Edge cases ---

describe('ScreenReaderNavigator – edge cases', () => {
  test('navigation returns null on empty node list', () => {
    const nodes: LinearNode[] = [];
    const cursor = new VirtualCursor(nodes);
    const nav = new ScreenReaderNavigator(cursor, nodes);
    expect(nav.moveToNextHeading()).toBeNull();
    expect(nav.moveToNextLandmark()).toBeNull();
    expect(nav.moveToNextLink()).toBeNull();
    expect(nav.moveToNextButton()).toBeNull();
    expect(nav.moveToNextFormField()).toBeNull();
    expect(nav.moveToNextTable()).toBeNull();
  });

  test('navigation returns null when no matching element exists', () => {
    const nodes: LinearNode[] = [
      ln('RootWebArea', 'Page'),
      ln('StaticText', 'Just text', { depth: 1 }),
    ];
    const nav = createNavigator(nodes);
    expect(nav.moveToNextHeading()).toBeNull();
    expect(nav.moveToNextLandmark()).toBeNull();
    expect(nav.moveToNextLink()).toBeNull();
    expect(nav.moveToNextButton()).toBeNull();
    expect(nav.moveToNextFormField()).toBeNull();
    expect(nav.moveToNextTable()).toBeNull();
  });

  test('list methods return empty arrays when no matching elements exist', () => {
    const nodes: LinearNode[] = [
      ln('RootWebArea', 'Page'),
      ln('StaticText', 'Just text', { depth: 1 }),
    ];
    const nav = createNavigator(nodes);
    expect(nav.getHeadingList()).toEqual([]);
    expect(nav.getLandmarkList()).toEqual([]);
    expect(nav.getLinkList()).toEqual([]);
  });
});
