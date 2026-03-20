export interface PageDefinition {
  name: string;
  path: string;
}

export interface ToolProfile {
  baseUrl: string;
  authMethod: 'form' | 'cookie' | 'header' | 'digest' | 'none';
  loginUrl?: string;
  usernameField?: string;
  passwordField?: string;
  tlsInsecure?: boolean;
  pages: PageDefinition[];
}

export interface AuditConfig {
  tools: Record<string, ToolProfile>;
}
