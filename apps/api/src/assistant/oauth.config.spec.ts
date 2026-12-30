import { describe, expect, it } from '@jest/globals';
import { ConfigService } from '@nestjs/config';

import { AssistantOAuthConfig } from './oauth.config.js';

describe('AssistantOAuthConfig', () => {
  it.each(['', '   '])('uses the web origin when the optional issuer is blank', (issuer) => {
    const config = new AssistantOAuthConfig(new ConfigService({
      NODE_ENV: 'production',
      CORS_ORIGIN: 'https://arcatv.example.test',
      MCP_PUBLIC_ORIGIN: issuer,
    }));

    expect(config.issuer).toBe('https://arcatv.example.test');
    expect(config.resource).toBe('https://arcatv.example.test/api/v1/mcp');
  });

  it('uses the explicitly configured API origin', () => {
    const config = new AssistantOAuthConfig(new ConfigService({
      NODE_ENV: 'development',
      CORS_ORIGIN: 'http://localhost:5181',
      MCP_PUBLIC_ORIGIN: 'http://localhost:3080',
    }));

    expect(config.uiOrigin).toBe('http://localhost:5181');
    expect(config.issuer).toBe('http://localhost:3080');
  });
});
