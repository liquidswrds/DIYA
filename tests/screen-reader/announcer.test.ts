import { generateAnnouncement, isUnlabeled } from '../../src/screen-reader/announcer';
import type { LinearNode } from '../../src/screen-reader/linearizer';

// Helper to create LinearNode concisely
function ln(
  role: string,
  name: string,
  opts?: Partial<LinearNode>,
): LinearNode {
  return { role, name, depth: 0, parentRole: null, ...opts };
}

// --- Role descriptions ---

describe('generateAnnouncement – role descriptions', () => {
  test('heading node announces "heading level N, [name]"', () => {
    expect(generateAnnouncement(ln('heading', 'Main Title', { level: 1 }))).toBe(
      'heading level 1, Main Title',
    );
    expect(generateAnnouncement(ln('heading', 'Subtitle', { level: 2 }))).toBe(
      'heading level 2, Subtitle',
    );
    expect(generateAnnouncement(ln('heading', 'Deep', { level: 6 }))).toBe(
      'heading level 6, Deep',
    );
  });

  test('heading without explicit level defaults to level 2', () => {
    expect(generateAnnouncement(ln('heading', 'No Level'))).toBe(
      'heading level 2, No Level',
    );
  });

  test('button announces "button, [name]"', () => {
    expect(generateAnnouncement(ln('button', 'Save'))).toBe('button, Save');
  });

  test('link announces "link, [name]"', () => {
    expect(generateAnnouncement(ln('link', 'Click here'))).toBe('link, Click here');
  });

  test('textbox announces "edit text, [name]"', () => {
    expect(generateAnnouncement(ln('textbox', 'Username'))).toBe('edit text, Username');
  });

  test('combobox announces "combo box, [name]"', () => {
    expect(generateAnnouncement(ln('combobox', 'Country'))).toBe('combo box, Country');
  });

  test('img announces "image, [name]"', () => {
    expect(generateAnnouncement(ln('img', 'Logo'))).toBe('image, Logo');
    expect(generateAnnouncement(ln('image', 'Photo'))).toBe('image, Photo');
  });

  test('radio announces "radio button, [name]"', () => {
    expect(generateAnnouncement(ln('radio', 'Option A', { checked: false }))).toBe(
      'radio button, not checked, Option A',
    );
  });

  test('tab announces "tab, [name]"', () => {
    expect(generateAnnouncement(ln('tab', 'Settings'))).toBe('tab, Settings');
  });

  test('menuitem announces "menu item, [name]"', () => {
    expect(generateAnnouncement(ln('menuitem', 'Copy'))).toBe('menu item, Copy');
  });

  test('alert announces "alert, [name]"', () => {
    expect(generateAnnouncement(ln('alert', 'Error occurred'))).toBe(
      'alert, Error occurred',
    );
  });

  test('dialog announces "dialog, [name]"', () => {
    expect(generateAnnouncement(ln('dialog', 'Confirm'))).toBe('dialog, Confirm');
  });

  test('landmark roles announce their role name', () => {
    expect(generateAnnouncement(ln('navigation', 'Main Nav'))).toBe(
      'navigation, Main Nav',
    );
    expect(generateAnnouncement(ln('main', 'Content'))).toBe('main, Content');
    expect(generateAnnouncement(ln('banner', 'Header'))).toBe('banner, Header');
    expect(generateAnnouncement(ln('contentinfo', 'Footer'))).toBe(
      'content info, Footer',
    );
  });

  test('searchbox announces "search text, [name]"', () => {
    expect(generateAnnouncement(ln('searchbox', 'Search'))).toBe(
      'search text, Search',
    );
  });
});

// --- Checkbox / radio states ---

describe('generateAnnouncement – checked state', () => {
  test('checkbox not checked announces "checkbox, not checked, [name]"', () => {
    expect(generateAnnouncement(ln('checkbox', 'Agree', { checked: false }))).toBe(
      'checkbox, not checked, Agree',
    );
  });

  test('checkbox checked announces "checkbox, checked, [name]"', () => {
    expect(generateAnnouncement(ln('checkbox', 'Agree', { checked: true }))).toBe(
      'checkbox, checked, Agree',
    );
  });

  test('checkbox mixed announces "checkbox, partially checked, [name]"', () => {
    expect(
      generateAnnouncement(ln('checkbox', 'Select All', { checked: 'mixed' })),
    ).toBe('checkbox, partially checked, Select All');
  });

  test('radio checked announces "radio button, checked, [name]"', () => {
    expect(generateAnnouncement(ln('radio', 'Yes', { checked: true }))).toBe(
      'radio button, checked, Yes',
    );
  });
});

// --- Pressed state ---

describe('generateAnnouncement – pressed state', () => {
  test('toggle button pressed announces "button, pressed, [name]"', () => {
    expect(generateAnnouncement(ln('button', 'Bold', { pressed: true }))).toBe(
      'button, pressed, Bold',
    );
  });

  test('toggle button not pressed announces "button, not pressed, [name]"', () => {
    expect(generateAnnouncement(ln('button', 'Bold', { pressed: false }))).toBe(
      'button, not pressed, Bold',
    );
  });
});

// --- Disabled state ---

describe('generateAnnouncement – disabled state', () => {
  test('disabled button announces "button, unavailable, [name]"', () => {
    expect(generateAnnouncement(ln('button', 'Submit', { disabled: true }))).toBe(
      'button, unavailable, Submit',
    );
  });

  test('disabled textbox announces "edit text, unavailable, [name]"', () => {
    expect(generateAnnouncement(ln('textbox', 'Email', { disabled: true }))).toBe(
      'edit text, unavailable, Email',
    );
  });
});

// --- Required state ---

describe('generateAnnouncement – required state', () => {
  test('required textbox announces "edit text, required, [name]"', () => {
    expect(generateAnnouncement(ln('textbox', 'Email', { required: true }))).toBe(
      'edit text, required, Email',
    );
  });
});

// --- Expanded/collapsed state ---

describe('generateAnnouncement – expanded/collapsed state', () => {
  test('expanded combobox announces "combo box, expanded, [name]"', () => {
    expect(
      generateAnnouncement(ln('combobox', 'Country', { expanded: true })),
    ).toBe('combo box, expanded, Country');
  });

  test('collapsed combobox announces "combo box, collapsed, [name]"', () => {
    expect(
      generateAnnouncement(ln('combobox', 'Country', { expanded: false })),
    ).toBe('combo box, collapsed, Country');
  });

  test('expanded treeitem announces "tree item, expanded, [name]"', () => {
    expect(
      generateAnnouncement(ln('treeitem', 'Folder', { expanded: true })),
    ).toBe('tree item, expanded, Folder');
  });

  test('expanded button with haspopup announces state', () => {
    expect(
      generateAnnouncement(
        ln('button', 'Menu', { expanded: true, haspopup: 'menu' }),
      ),
    ).toBe('button, expanded, Menu');
  });

  test('expanded node without haspopup or combobox/treeitem role does not announce state', () => {
    // A regular button with expanded but no haspopup — should NOT include expanded
    expect(
      generateAnnouncement(ln('button', 'Toggle', { expanded: true })),
    ).toBe('button, Toggle');
  });
});

// --- Value ---

describe('generateAnnouncement – value', () => {
  test('textbox with value includes value in announcement', () => {
    expect(
      generateAnnouncement(ln('textbox', 'Search', { value: 'hello' })),
    ).toBe('edit text, Search, hello');
  });

  test('slider with value includes value', () => {
    expect(
      generateAnnouncement(ln('slider', 'Volume', { value: '50%' })),
    ).toBe('slider, Volume, 50%');
  });
});

// --- StaticText ---

describe('generateAnnouncement – StaticText', () => {
  test('StaticText announces only the name', () => {
    expect(generateAnnouncement(ln('StaticText', 'Hello world'))).toBe('Hello world');
  });

  test('StaticText with empty name returns empty string', () => {
    expect(generateAnnouncement(ln('StaticText', ''))).toBe('');
  });
});

// --- Generic containers ---

describe('generateAnnouncement – silent roles', () => {
  test('generic container returns empty string', () => {
    expect(generateAnnouncement(ln('generic', 'Named area'))).toBe('');
  });

  test('InlineTextBox returns empty string', () => {
    expect(generateAnnouncement(ln('InlineTextBox', 'text'))).toBe('');
  });
});

// --- Unlabeled elements ---

describe('generateAnnouncement – unlabeled elements', () => {
  test('link with no name announces "link, unlabeled"', () => {
    expect(generateAnnouncement(ln('link', ''))).toBe('link, unlabeled');
  });

  test('button with no name announces "button, unlabeled"', () => {
    expect(generateAnnouncement(ln('button', ''))).toBe('button, unlabeled');
  });

  test('textbox with no name announces "edit text, unlabeled"', () => {
    expect(generateAnnouncement(ln('textbox', ''))).toBe('edit text, unlabeled');
  });

  test('non-interactive node with no name announces just the role', () => {
    expect(generateAnnouncement(ln('navigation', ''))).toBe('navigation');
  });

  test('landmark with no name announces just the role', () => {
    expect(generateAnnouncement(ln('main', ''))).toBe('main');
  });
});

// --- Combined states ---

describe('generateAnnouncement – combined states', () => {
  test('disabled checked checkbox announces all states', () => {
    expect(
      generateAnnouncement(
        ln('checkbox', 'Accept', { checked: true, disabled: true }),
      ),
    ).toBe('checkbox, checked, unavailable, Accept');
  });

  test('required disabled textbox announces all states', () => {
    expect(
      generateAnnouncement(
        ln('textbox', 'Email', { disabled: true, required: true }),
      ),
    ).toBe('edit text, unavailable, required, Email');
  });
});

// --- Switch role (uses checked state like checkbox) ---

describe('generateAnnouncement – switch role', () => {
  test('switch on announces "switch, checked, [name]"', () => {
    expect(generateAnnouncement(ln('switch', 'Dark mode', { checked: true }))).toBe(
      'switch, checked, Dark mode',
    );
  });

  test('switch off announces "switch, not checked, [name]"', () => {
    expect(generateAnnouncement(ln('switch', 'Dark mode', { checked: false }))).toBe(
      'switch, not checked, Dark mode',
    );
  });

  test('unlabeled switch announces "switch, unlabeled"', () => {
    expect(generateAnnouncement(ln('switch', ''))).toBe('switch, unlabeled');
  });
});

// --- Unknown roles fall back to role name ---

describe('generateAnnouncement – unknown roles', () => {
  test('unknown role uses role string as description', () => {
    expect(generateAnnouncement(ln('custom-widget', 'Widget'))).toBe(
      'custom-widget, Widget',
    );
  });

  test('unknown role with empty name shows only role', () => {
    expect(generateAnnouncement(ln('custom-widget', ''))).toBe('custom-widget');
  });
});

// --- isUnlabeled helper ---

describe('isUnlabeled', () => {
  test('returns true for interactive element with empty name', () => {
    expect(isUnlabeled(ln('button', ''))).toBe(true);
    expect(isUnlabeled(ln('link', ''))).toBe(true);
    expect(isUnlabeled(ln('textbox', ''))).toBe(true);
    expect(isUnlabeled(ln('checkbox', ''))).toBe(true);
    expect(isUnlabeled(ln('radio', ''))).toBe(true);
    expect(isUnlabeled(ln('combobox', ''))).toBe(true);
    expect(isUnlabeled(ln('menuitem', ''))).toBe(true);
    expect(isUnlabeled(ln('tab', ''))).toBe(true);
    expect(isUnlabeled(ln('switch', ''))).toBe(true);
    expect(isUnlabeled(ln('slider', ''))).toBe(true);
    expect(isUnlabeled(ln('spinbutton', ''))).toBe(true);
    expect(isUnlabeled(ln('searchbox', ''))).toBe(true);
  });

  test('returns true for interactive element with whitespace-only name', () => {
    expect(isUnlabeled(ln('button', '   '))).toBe(true);
    expect(isUnlabeled(ln('link', '\t'))).toBe(true);
  });

  test('returns false for interactive element with a name', () => {
    expect(isUnlabeled(ln('button', 'Save'))).toBe(false);
    expect(isUnlabeled(ln('link', 'Click'))).toBe(false);
  });

  test('returns false for non-interactive element even with empty name', () => {
    expect(isUnlabeled(ln('heading', ''))).toBe(false);
    expect(isUnlabeled(ln('navigation', ''))).toBe(false);
    expect(isUnlabeled(ln('main', ''))).toBe(false);
    expect(isUnlabeled(ln('img', ''))).toBe(false);
    expect(isUnlabeled(ln('StaticText', ''))).toBe(false);
    expect(isUnlabeled(ln('paragraph', ''))).toBe(false);
  });
});
