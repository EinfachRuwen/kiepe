// Apple-Push braucht ein bezahltes Entwicklerkonto. Kiepe holt Nachrichten selbst ab, deshalb kommt das Push-Recht wieder raus:
// Mit ihm könnte ein kostenloses Konto (SideStore, Xcode) die App nicht signieren.
const { withEntitlementsPlist } = require('expo/config-plugins');
module.exports = (config) => withEntitlementsPlist(config, (c) => { delete c.modResults['aps-environment']; return c; });
