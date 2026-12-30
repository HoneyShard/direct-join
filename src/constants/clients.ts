export const CLIENT_NAME_VANILLA = "Vanilla";
export const CLIENT_NAME_MACSPLOIT = "MacSploit";
export const CLIENT_NAME_OPIUMWARE = "Opiumware";

// Clients installed from an IPA are named "iOS <label>", there can be several
export const CLIENT_PREFIX_IOS = "iOS ";
// Preset with file tools and a global key, only accepts IPAs containing Opiumware
export const CLIENT_NAME_OPIUMWARE_IOS = "iOS Opiumware";

export const CLIENT_NAMES = [
    CLIENT_NAME_VANILLA,
    CLIENT_NAME_MACSPLOIT,
    CLIENT_NAME_OPIUMWARE,
] as const;

export const CLIENT_MODIFIED = [
    CLIENT_NAME_MACSPLOIT,
    CLIENT_NAME_OPIUMWARE,
] as const;

// Version recorded for installs done through a custom command, which cannot be tracked
export const CUSTOM_INSTALL_VERSION = "custom";
