import { invoke } from "@tauri-apps/api/core";
import {
    CLIENT_NAME_MACSPLOIT,
    CLIENT_NAME_OPIUMWARE,
    CLIENT_NAME_VANILLA,
    CLIENT_PREFIX_IOS,
    CUSTOM_INSTALL_VERSION,
} from "../constants";
import { useConfigStore, useStore, useVersionStore } from "../store";
import type { IState } from "../types";
import type { ILaunchTarget } from "../types/state";
import { resolveJoinTarget, resolveRejoinTarget } from "./join";
import { updateProfile } from "./profiles";
import { noteLaunch } from "./relaunch";

// Launches share the client bundle's Info.plist (the bundle identifier is
// rewritten per profile right before spawning), so they must not interleave.
// Otherwise concurrent relaunches end up running under the same identifier.
const LAUNCH_SETTLE_MS = 4_000;
let launchQueue: Promise<unknown> = Promise.resolve();

/** Whether the client was installed from an IPA. */
export function isIosClient(client: string) {
    return client.startsWith(CLIENT_PREFIX_IOS);
}

/**
 * Launches a client for a profile with the given cookie.
 * Launches are serialized, see above.
 * Unlocks keychain, writes cookies, modifies bundle identifier, and starts the client.
 * @param client - The client name to launch
 * @param profileId - The ID of the profile to launch
 * @param cookie - The cookie for the profile
 * @returns The launch result with state information
 */
export function launchClient(
    client: string,
    profileId: string,
    cookie: string,
    target?: ILaunchTarget,
) {
    const run = launchQueue.then(() =>
        launchClientUnlocked(client, profileId, cookie, target),
    );
    // The player only reads its bundle identifier (and so its cookies) a moment
    // after spawning, keep the plist untouched until then
    launchQueue = run
        .catch(() => {})
        .then(() => new Promise((r) => setTimeout(r, LAUNCH_SETTLE_MS)));
    return run;
}

async function launchClientUnlocked(
    client: string,
    profileId: string,
    cookie: string,
    target?: ILaunchTarget,
) {
    const store = useStore.getState();

    const profile = store.profiles.find((p) => p.id === profileId);
    if (!profile) throw new Error("Profile not found. Please try again.");

    // iOS clients keep everything inside the profile's environment, their
    // cookies are written by launch_client
    const ios = isIosClient(client);

    if (!ios) await unlockKeychain(profileId);

    const created = await invoke<null>("create_environment", {
        id: profileId,
    }).catch((err) => new Error(err));
    if (created instanceof Error) throw created;

    if (!ios) {
        const written = await invoke<null>("write_cookies", {
            profileId,
            cookie,
        }).catch((err) => new Error(err));
        if (written instanceof Error) throw written;

        const modified = await invoke<null>("modify_bundle_identifier", {
            client,
            profileId,
        }).catch((err) => new Error(err));
        if (modified instanceof Error) throw modified;
    }

    const resolvedTarget = target ?? resolveJoinTarget(profile);

    const launched = await invoke<IState>("launch_client", {
        client,
        profileId,
        cookie,
        placeId: resolvedTarget.placeId,
        jobId: resolvedTarget.jobId,
        privateServerLink: resolvedTarget.privateServerLink,
    }).catch((err) => new Error(err));
    if (launched instanceof Error) throw launched;

    const newProfile = {
        ...profile,
        lastPlayedAt: Date.now(),
    };

    await updateProfile(newProfile);

    return launched;
}

async function unlockKeychain(profileId: string) {
    const unlocked = await invoke<number>("unlock_keychain", {
        profileId,
    }).catch((err: string) => new Error(err));
    if (unlocked instanceof Error) throw unlocked;

    if (unlocked === 50)
        throw new Error(
            "Keychain was not found. It seems like your profile is corrupted, please remove the profile and create it again.",
        );
    else if (unlocked === 51) {
    } // Keychain cannot be unlocked, just proceed
    else if (unlocked !== 0)
        throw new Error(`Could not unlock keychain with code ${unlocked}.`);
}

/**
 * Full launch flow for a profile: validates the setup, resolves the client,
 * launches it and records the state in the store. Shared by the Launch button
 * and the auto relaunch watchdog.
 * @param profileId - The profile to launch
 * @param client - The client name to launch
 */
export async function startProfile(
    profileId: string,
    client: string,
    target?: ILaunchTarget,
    options?: { rejoin?: boolean; rejoinTarget?: ILaunchTarget },
) {
    const profile = useStore
        .getState()
        .profiles.find((p) => p.id === profileId);
    if (!profile) throw new Error("Profile not found. Please try again.");

    // An explicit target (groups) wins; otherwise profile join settings are
    // used, or the rejoin settings when this launch is an auto relaunch.
    const launchTarget =
        target ??
        (options?.rejoin
            ? resolveRejoinTarget(profile)
            : resolveJoinTarget(profile));

    const launched = await launchClient(
        client,
        profile.id,
        profile.cookie,
        launchTarget,
    );
    if (client === CLIENT_NAME_VANILLA) {
        launched.connected = true;
        launched.client = CLIENT_NAME_VANILLA;
    }
    useStore.getState().updateState(launched);
    noteLaunch(profile.id, client, target, options?.rejoinTarget);
}

/**
 * Stops a running client process.
 * @param pid - The process ID of the client to stop
 */
export async function stopClient(pid: number) {
    const stopped = await invoke("stop_client", { pid }).catch(
        (err) => new Error(err),
    );
    if (stopped instanceof Error) throw stopped;
    if (!stopped)
        throw new Error("Client could not be stopped due to an unknown error.");
}

/**
 * Installs a client and adds it to the configuration.
 * @param client - The client name to install
 */
export async function installClient(client: string) {
    const version = useVersionStore.getState();

    let clientVersion = version.roblox.clientVersionUpload;
    let dylibVersion = version.roblox.version;
    if (client === CLIENT_NAME_VANILLA) {
        if (!clientVersion)
            throw new Error("Roblox version is not fetched yet.");
        if (!dylibVersion) throw new Error("Dylib version is not fetched yet.");
    } else if (client === CLIENT_NAME_MACSPLOIT) {
        if (
            !version.macsploit.clientVersionUpload ||
            !version.macsploit.relVersion
        )
            throw new Error("MacSploit version is not fetched yet.");

        clientVersion = version.macsploit.clientVersionUpload;
        dylibVersion = version.macsploit.relVersion;
    } else if (client === CLIENT_NAME_OPIUMWARE) {
        if (
            !version.opiumware.SupportedRobloxVersion ||
            !version.opiumware.CurrentVersion
        )
            throw new Error("Opiumware version is not fetched yet.");

        clientVersion = version.opiumware.SupportedRobloxVersion;
        dylibVersion = version.opiumware.CurrentVersion;
    }

    const installed = await invoke("install_client", {
        client,
        version: clientVersion,
    }).catch((err: string) => new Error(err));
    if (installed instanceof Error) throw installed;

    await recordInstall(client, dylibVersion);
}

/**
 * Installs Opiumware from a user supplied install command (e.g. a private Apple Silicon build).
 * @param command - Shell command that leaves a patched Roblox.app in Applications
 */
export async function installOpiumwareCustom(command: string) {
    const installed = await invoke("install_opiumware_custom", {
        command,
    }).catch((err: string) => new Error(err));
    if (installed instanceof Error) throw installed;

    await recordInstall(CLIENT_NAME_OPIUMWARE, CUSTOM_INSTALL_VERSION);
}

/**
 * Opens a file picker for an IPA.
 * @returns The selected path, or null when cancelled
 */
export async function pickIpa() {
    const path = await invoke<string | null>("pick_ipa").catch(
        (err: string) => new Error(err),
    );
    if (path instanceof Error) throw path;
    return path;
}

/**
 * Installs an iOS client from a decrypted IPA, replacing one with the same name.
 * @param client - The client name, starting with the iOS prefix
 * @param path - Path of the IPA file
 */
export async function installIpa(client: string, path: string) {
    const version = await invoke<string>("install_ipa", { client, path }).catch(
        (err: string) => new Error(err),
    );
    if (version instanceof Error) throw version;

    await recordInstall(client, version);
}

/** Whether a global key for Opiumware on iOS is set. */
export function hasOpiumwareIosKey() {
    return invoke<boolean>("has_opiumware_ios_key");
}

/**
 * Sets the Opiumware key every profile gets when it launches an iOS client with Opiumware.
 * @param key - The license key, an empty one removes it
 */
export function setOpiumwareIosKey(key: string) {
    return invoke<void>("set_opiumware_ios_key", { key });
}

async function recordInstall(client: string, version: string) {
    const config = useConfigStore.getState();
    const newConfig = {
        ...config.config,
        clients: [
            ...config.config.clients.filter((c) => c.name !== client),
            { name: client, version },
        ],
    };

    const written = await import("./config").then(({ writeConfig }) =>
        writeConfig(newConfig),
    );
    if (written) config.setConfig(newConfig);
}

/**
 * Removes a client from the system and updates the configuration.
 * @param client - The client name to remove
 */
export async function removeClient(client: string) {
    const installed = await invoke("remove_client", { client }).catch(
        (err: string) => new Error(err),
    );
    if (installed instanceof Error) throw installed;

    const config = useConfigStore.getState();
    const newConfig = {
        ...config.config,
        client: config.config.client === client ? null : config.config.client,
        clients: config.config.clients.filter((c) => c.name !== client),
    };
    config.setConfig(newConfig);

    await import("./config").then(({ writeConfig }) => writeConfig(newConfig));
}
