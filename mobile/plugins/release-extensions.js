// expo-widgets baut den Widget-Teil auch im Release ohne Optimierung. Xcode legt dann unsignierte Hilfsdateien
// (*.debug.dylib, __preview.dylib) daneben: langsamer, und SideStore kann beim Signieren daran scheitern.
const { withXcodeProject } = require('expo/config-plugins');
const fix = (project) => {
  for (const c of Object.values(project.pbxXCBuildConfigurationSection())) {
    if (c?.name !== 'Release' || !c.buildSettings?.PRODUCT_BUNDLE_IDENTIFIER) continue;
    c.buildSettings.ENABLE_DEBUG_DYLIB = 'NO';
    c.buildSettings.SWIFT_OPTIMIZATION_LEVEL = '"-O"';
    c.buildSettings.SWIFT_COMPILATION_MODE = 'wholemodule';
  }
  return project;
};
module.exports = (config) => withXcodeProject(config, (c) => { fix(c.modResults); return c; });
module.exports.fix = fix;
