const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

/** Plain HTTP is allowed only to the phone itself and the emulator's host, for tests. Every real server uses HTTPS. */
const xml = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="false">
    <trust-anchors>
      <certificates src="system" />
      <certificates src="user" />
    </trust-anchors>
  </base-config>
  <domain-config cleartextTrafficPermitted="true">
    <domain includeSubdomains="false">localhost</domain>
    <domain includeSubdomains="false">127.0.0.1</domain>
    <domain includeSubdomains="false">10.0.2.2</domain>
  </domain-config>
</network-security-config>
`;
module.exports = (config) =>
  withDangerousMod(
    withAndroidManifest(config, (c) => {
      const app = c.modResults.manifest.application[0].$;
      app['android:networkSecurityConfig'] = '@xml/network_security_config';
      delete app['android:usesCleartextTraffic'];
      return c;
    }),
    [
      'android',
      (c) => {
        const dir = join(c.modRequest.platformProjectRoot, 'app/src/main/res/xml');
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, 'network_security_config.xml'), xml);
        return c;
      },
    ],
  );
