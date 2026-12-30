import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { motion } from "motion/react";
import { useEffect, useRef } from "react";
import {
    CLIENT_NAME_MACSPLOIT,
    CLIENT_NAME_OPIUMWARE,
    CLIENT_NAME_OPIUMWARE_IOS,
    CLIENT_NAME_VANILLA,
    CLIENT_PREFIX_IOS,
    DECOMPILER_LIST,
    URL_OPIUMWARE,
    URL_RAPTOR_FUN,
    URL_ROBLOX_HOME,
} from "../../constants";
import { useConfigStore, useModalStore, useVersionStore } from "../../store";
import type { IInstallProgress } from "../../types/install";
import {
    hasOpiumwareIosKey,
    installClient,
    installIpa,
    installOpiumwareCustom,
    isIosClient,
    pickIpa,
    removeClient,
    setOpiumwareIosKey,
    writeConfig,
} from "../../utils";
import { showErrorModal } from "../../utils/modal";
import Client from "./Client";
import Option from "./Option";

interface Props {
    children?: React.ReactNode;
}

export default function Settings(_props: Props) {
    const modal = useModalStore();
    const config = useConfigStore();
    const version = useVersionStore();
    const installModalId = useRef<string | null>(null);

    /*
    Monitor installation progress events
    Listens for install-progress events and updates the modal with progress text
    And percentage based on the current installation state (downloading, installing, etc.).
    */
    useEffect(() => {
        const unlisten = listen<IInstallProgress>(
            "install-progress",
            (event) => {
                if (!installModalId.current) return;

                switch (event.payload.state) {
                    case "download-roblox": {
                        if (!event.payload.progress) return;
                        const downloaded = event.payload.progress[0];
                        const total = event.payload.progress[1];
                        const percent = Math.round((downloaded / total) * 100);

                        modal.update(installModalId.current, {
                            progressText: `Downloading Roblox: ${Math.round(downloaded / 1024 / 1024)} MB / ${Math.round(total / 1024 / 1024)} MB`,
                            progress: percent,
                        });
                        break;
                    }
                    case "download-insert-dylib": {
                        modal.update(installModalId.current, {
                            progressText: "Downloading insert_dylib...",
                            progress: 10,
                        });
                        break;
                    }
                    case "install-insert-dylib": {
                        modal.update(installModalId.current, {
                            progressText: "Installing insert_dylib...",
                            progress: 20,
                        });
                        break;
                    }
                    case "install-roblox": {
                        modal.update(installModalId.current, {
                            progressText: "Installing Roblox client...",
                            progress: 35,
                        });
                        break;
                    }
                    case "install-ipa": {
                        modal.update(installModalId.current, {
                            progressText: "Extracting IPA...",
                            progress: 10,
                        });
                        break;
                    }
                    case "convert-ipa": {
                        modal.update(installModalId.current, {
                            progressText: "Converting app for macOS...",
                            progress: 50,
                        });
                        break;
                    }
                    case "run-installer": {
                        modal.update(installModalId.current, {
                            progressText: "Running install command...",
                            progress: 10,
                        });
                        break;
                    }
                    case "download-dylib": {
                        modal.update(installModalId.current, {
                            progressText: "Downloading dylib...",
                            progress: 50,
                        });
                        break;
                    }
                    case "remove-codesign": {
                        modal.update(installModalId.current, {
                            progressText: "Removing codesign...",
                            progress: 65,
                        });
                        break;
                    }
                    case "insert-dylib": {
                        modal.update(installModalId.current, {
                            progressText: "Inserting dylib...",
                            progress: 80,
                        });
                        break;
                    }
                    case "apply-codesign": {
                        modal.update(installModalId.current, {
                            progressText: "Applying codesign...",
                            progress: 90,
                        });
                        break;
                    }
                }
            },
        );

        return () => {
            unlisten.then((unlisten) => unlisten());
        };
    }, [modal.update]);

    async function onInstall(
        client: string,
        install: () => Promise<void> = () => installClient(client),
    ) {
        // An IPA install replaces the old one itself, once the IPA proved usable
        const removed = isIosClient(client)
            ? null
            : await removeClient(client).catch((err) => new Error(err));
        if (removed instanceof Error) {
            const id = crypto.randomUUID();
            modal.add({
                id,
                title: `Failed to remove ${client}`,
                text: removed.message,
                buttons: [
                    {
                        text: "Okay",
                        onClick: () => modal.remove(id),
                    },
                ],
            });
            return;
        }

        const id = crypto.randomUUID();
        installModalId.current = id; // install modal id
        modal.add({
            id,
            title: `Installing ${client}`,
            text: "Please do not close the application until the installation finishes.",
            progressText: "Preparing installation...",
            progress: 0,
            buttons: [],
        });

        const installed = await install().catch(
            (err) => new Error(err),
        );
        if (installed instanceof Error) {
            const _id = crypto.randomUUID();
            modal.add({
                id: _id,
                title: `Failed to install ${client}`,
                text: installed.message,
                buttons: [
                    {
                        text: "Okay",
                        onClick: () => {
                            modal.remove(id);
                            modal.remove(_id);
                            installModalId.current = null;
                        },
                    },
                ],
            });
            installModalId.current = null;
            return;
        }

        modal.update(id, {
            progressText: "Installation complete!",
            progress: 100,
        });

        const _id = crypto.randomUUID();
        modal.add({
            id: _id,
            title: `Installed ${client}`,
            text: `${client} is now installed on your device!`,
            buttons: [
                {
                    text: "Okay",
                    onClick: () => {
                        modal.remove(id);
                        modal.remove(_id);
                        installModalId.current = null;
                    },
                },
            ],
        });
        installModalId.current = null;
    }

    function onInstallSilicon() {
        const id = crypto.randomUUID();
        modal.add({
            id,
            title: "Silicon Install",
            text: "Paste the install command you were given.\nIt runs in your shell as-is, only use commands you trust.",
            input: { placeholder: "curl -fsSL ... | bash", value: "" },
            buttons: [
                {
                    text: "Cancel",
                    onClick: () => modal.remove(id),
                },
                {
                    text: "Install",
                    onClick: () => {
                        const command =
                            useModalStore
                                .getState()
                                .modals.find((m) => m.id === id)?.input
                                ?.value ?? "";
                        modal.remove(id);
                        if (!command.trim()) return;
                        onInstall(CLIENT_NAME_OPIUMWARE, () =>
                            installOpiumwareCustom(command),
                        );
                    },
                },
            ],
        });
    }

    /**
     * Installs an iOS client from a user selected IPA.
     * @param client - The client to install or replace, asks for a name when omitted
     */
    async function onInstallIpa(client?: string) {
        const path = await pickIpa().catch((err: Error) => err);
        if (path instanceof Error) {
            showErrorModal("Failed to select an IPA", path.message);
            return;
        }
        if (!path) return;

        const fileName = path.split("/").pop() ?? path;
        const text = [
            fileName,
            "Only install IPAs you trust. The client gets access to the accounts you launch with it,",
            "and macOS will not check it because its download flag is removed.",
        ];
        if (!client)
            text.push("An iOS client with the same name will be replaced.");

        const id = crypto.randomUUID();
        modal.add({
            id,
            title: client ? `Install ${client}` : "Install iOS Client",
            text: text.join("\n"),
            input: client
                ? undefined
                : {
                      placeholder: "Client name",
                      value: fileName
                          .replace(/\.ipa$/i, "")
                          .replace(/[^\w .-]/g, "")
                          .slice(0, 32),
                  },
            buttons: [
                {
                    text: "Cancel",
                    onClick: () => modal.remove(id),
                },
                {
                    text: "Install",
                    onClick: () => {
                        const label = useModalStore
                            .getState()
                            .modals.find((m) => m.id === id)
                            ?.input?.value.trim()
                            .replace(/^ios\s+/i, "");
                        if (!client && !label) return;
                        modal.remove(id);

                        const name = client ?? `${CLIENT_PREFIX_IOS}${label}`;
                        onInstall(name, () => installIpa(name, path));
                    },
                },
            ],
        });
    }

    async function onSetOpiumwareIosKey() {
        const hasKey = await hasOpiumwareIosKey().catch(
            (err) => new Error(String(err)),
        );
        if (hasKey instanceof Error) {
            showErrorModal("Failed to read the key", hasKey.message);
            return;
        }

        const id = crypto.randomUUID();
        const save = (key: string) => {
            modal.remove(id);
            setOpiumwareIosKey(key)
                .then(() =>
                    showErrorModal(
                        key ? "Key saved" : "Key removed",
                        key
                            ? "Profiles get this key the next time they launch Opiumware on iOS."
                            : "Profiles keep the key they have now.",
                    ),
                )
                .catch((err) =>
                    showErrorModal("Failed to save the key", String(err)),
                );
        };
        modal.add({
            id,
            title: "Global Opiumware iOS Key",
            text: [
                "Used by all profiles, replaces the key they have when launching.",
                hasKey ? "A key is currently set." : "No key is set yet.",
            ].join("\n"),
            input: {
                placeholder: hasKey ? "New license key" : "License key",
                value: "",
            },
            buttons: [
                {
                    text: "Cancel",
                    onClick: () => modal.remove(id),
                },
                ...(hasKey
                    ? [{ text: "Remove", onClick: () => save("") }]
                    : []),
                {
                    text: "Save",
                    onClick: () => {
                        const key = useModalStore
                            .getState()
                            .modals.find((m) => m.id === id)
                            ?.input?.value.trim();
                        if (key) save(key);
                    },
                },
            ],
        });
    }

    async function onRemove(client: string) {
        const removed = await removeClient(client).catch(
            (err) => new Error(err),
        );
        if (removed instanceof Error) {
            const id = crypto.randomUUID();
            modal.add({
                id,
                title: `Failed to remove ${client}`,
                text: removed.message,
                buttons: [
                    {
                        text: "Okay",
                        onClick: () => modal.remove(id),
                    },
                ],
            });
            return;
        }

        const id = crypto.randomUUID();
        modal.add({
            id,
            title: `Removed ${client}`,
            text: `${client} is now removed from your device!`,
            buttons: [
                {
                    text: "Okay",
                    onClick: () => modal.remove(id),
                },
            ],
        });
    }

    async function switchDecompiler() {
        const index = DECOMPILER_LIST.indexOf(
            config.config.decompiler as (typeof DECOMPILER_LIST)[number],
        );
        const newDecompiler =
            DECOMPILER_LIST[(index + 1) % DECOMPILER_LIST.length];

        await invoke<void>("update_decompiler", { decompiler: newDecompiler });

        const newConfig = {
            ...config.config,
            decompiler: newDecompiler,
        };

        const written = await writeConfig(newConfig);
        if (!written) return;

        config.setConfig(newConfig);
    }

    async function cleanCache() {
        const cleaned = await invoke<number>("clean_cache").catch(
            (err: Error) => err,
        );
        if (cleaned instanceof Error) {
            const id = crypto.randomUUID();
            modal.add({
                id,
                title: "Failed to clean cache",
                text: cleaned.message,
                buttons: [
                    {
                        text: "Okay",
                        onClick: () => modal.remove(id),
                    },
                ],
            });
            return;
        }

        if (cleaned === 0) {
            const id = crypto.randomUUID();
            modal.add({
                id,
                title: "No Cache",
                text: "You do not have any installation cache left on your device!",
                buttons: [
                    {
                        text: "Okay",
                        onClick: () => modal.remove(id),
                    },
                ],
            });
            return;
        }

        const id = crypto.randomUUID();
        modal.add({
            id,
            title: "Cleaned Cache",
            text: `Freed ${(cleaned / 1024 / 1024).toFixed(1)} MB from your device!`,
            buttons: [
                {
                    text: "Okay",
                    onClick: () => modal.remove(id),
                },
            ],
        });
    }

    async function openClientFolder() {
        const open = await invoke<number>("open_client_folder").catch(
            (err) => new Error(err),
        );

        if (open instanceof Error) {
            const id = crypto.randomUUID();
            modal.add({
                id,
                title: "Failed to open client folder",
                text: open.message,
                buttons: [
                    {
                        text: "Okay",
                        onClick: () => modal.remove(id),
                    },
                ],
            });
            return;
        }

        if (open !== 0) {
            const id = crypto.randomUUID();
            modal.add({
                id,
                title: "Failed to open client folder",
                text: `Could not open client folder with code ${open}.`,
                buttons: [
                    {
                        text: "Okay",
                        onClick: () => modal.remove(id),
                    },
                ],
            });
            return;
        }
    }

    const style: React.CSSProperties = {
        display: "flex",
        flexDirection: "column",
        flexGrow: 1,
        gap: 12,
        width: "100%",
        overflowY: "scroll",
    };

    const containerStyle: React.CSSProperties = {
        display: "flex",
        gap: 12,
        minHeight: "fit-content",
    };

    const robloxInstallation = config.config.clients.find(
        (client) => client.name === CLIENT_NAME_VANILLA,
    );
    const macsploitInstallation = config.config.clients.find(
        (client) => client.name === CLIENT_NAME_MACSPLOIT,
    );
    const opiumwareInstallation = config.config.clients.find(
        (client) => client.name === CLIENT_NAME_OPIUMWARE,
    );

    const opiumwareIosInstallation = config.config.clients.find(
        (client) => client.name === CLIENT_NAME_OPIUMWARE_IOS,
    );
    const iosInstallations = config.config.clients.filter(
        (client) =>
            isIosClient(client.name) &&
            client.name !== CLIENT_NAME_OPIUMWARE_IOS,
    );

    return (
        <main style={style}>
            <div style={containerStyle}>
                <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0 * 0.05 }}
                    style={{ flex: 1 }}
                >
                    <Client
                        installation={robloxInstallation}
                        version={version.roblox}
                        thumbnail="/roblox.svg"
                        onInstall={onInstall}
                        onRemove={onRemove}
                        href={URL_ROBLOX_HOME}
                    >
                        Vanilla
                    </Client>
                </motion.div>
                <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 1 * 0.05 }}
                    style={{ flex: 1 }}
                >
                    <Client
                        installation={macsploitInstallation}
                        version={version.macsploit}
                        thumbnail="/macsploit.png"
                        onInstall={onInstall}
                        onRemove={onRemove}
                        href={URL_RAPTOR_FUN}
                    >
                        MacSploit
                    </Client>
                </motion.div>
                <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 2 * 0.05 }}
                    style={{ flex: 1 }}
                >
                    <Client
                        installation={opiumwareInstallation}
                        version={version.opiumware}
                        thumbnail="/opiumware.jpg"
                        onInstall={onInstall}
                        onRemove={onRemove}
                        href={URL_OPIUMWARE}
                        onInstallSilicon={onInstallSilicon}
                    >
                        Opiumware
                    </Client>
                </motion.div>
            </div>
            <div style={{ ...containerStyle, flexWrap: "wrap" }}>
                <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    style={{ flex: "1 1 30%" }}
                >
                    <Client
                        installation={opiumwareIosInstallation}
                        thumbnail="/opiumware.jpg"
                        onInstall={onInstallIpa}
                        onRemove={onRemove}
                        onSetKey={onSetOpiumwareIosKey}
                    >
                        {CLIENT_NAME_OPIUMWARE_IOS}
                    </Client>
                </motion.div>
                {iosInstallations.map((installation) => (
                    <motion.div
                        key={installation.name}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        style={{ flex: "1 1 30%" }}
                    >
                        <Client
                            installation={installation}
                            thumbnail="/roblox.svg"
                            onInstall={onInstallIpa}
                            onRemove={onRemove}
                        >
                            {installation.name}
                        </Client>
                    </motion.div>
                ))}
            </div>
            <div style={containerStyle}>
                <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 3 * 0.05 }}
                    style={{ flex: 1 }}
                >
                    <Option
                        title="iOS Client (IPA)"
                        onClick={() => onInstallIpa()}
                    >
                        Install
                    </Option>
                </motion.div>
                <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 3 * 0.05 }}
                    style={{ flex: 1 }}
                >
                    <Option title="Installation Cache" onClick={cleanCache}>
                        Clear
                    </Option>
                </motion.div>
                <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 4 * 0.05 }}
                    style={{ flex: 1 }}
                >
                    <Option
                        title="Open Client Folder"
                        onClick={openClientFolder}
                    >
                        Open
                    </Option>
                </motion.div>
                <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 5 * 0.05 }}
                    style={{ flex: 1 }}
                >
                    <Option title="Decompiler" onClick={switchDecompiler}>
                        {config.config.decompiler.charAt(0).toUpperCase() +
                            config.config.decompiler.slice(1)}
                    </Option>
                </motion.div>
            </div>
        </main>
    );
}
