import type { Page } from 'playwright';

export interface AccessibilityNode {
  role: string;
  name: string;
  value?: string;
  description?: string;
  keyshortcuts?: string;
  roledescription?: string;
  valuetext?: string;
  disabled?: boolean;
  checked?: boolean | 'mixed';
  pressed?: boolean | 'mixed';
  level?: number;
  autocomplete?: string;
  haspopup?: string;
  invalid?: string;
  orientation?: string;
  focused?: boolean;
  children?: AccessibilityNode[];
}

export interface PageAuditContext {
  url: string;
  pageName: string;
  accessibilityTree: AccessibilityNode;
  domContent: string;
  page: Page;                    // live page for interactive tests
  timestamp: string;             // ISO 8601
}
