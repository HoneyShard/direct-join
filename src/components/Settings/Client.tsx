import type { IClient } from "../../types/config";
import type {
    IMacsploitVersion,
    IOpiumwareVersion,
    IRobloxVersion,
} from "../../types/version";
import {
    CLIENT_NAME_VANILLA,
    CLIENT_NAME_MACSPLOIT,
    STATUS_NOT_INSTALLED,
    CLIENT_NAME_OPIUMWARE,
    CUSTOM_INSTALL_VERSION,
} from "../../constants";
import TrashIcon from "../icons/TrashIcon";
import Button from "../Shared/Button";
import Status from "../Shared/Status";
import Text from "./Text";
import Thumbnail from "./Thumbnail";

interface Props {
    installation?: IClient;
    /** Omitted for clients without a known latest version. */
    version?: IRobloxVersion | IMacsploitVersion | IOpiumwareVersion;
    thumbnail: string;
    href?: string;
    onInstall: (client: string) => void;
    onRemove: (client: string) => void;
    onInstallSilicon?: () => void;
    /** Shows a button to set the license key. */
    onSetKey?: () => void;
    children?: React.ReactNode;
}

export default function Client({
    installation,
    version,
    thumbnail,
    href,
    onInstall,
    onRemove,
    onInstallSilicon,
    onSetKey,
    children,
}: Props) {
    const client = children?.toString() ?? CLIENT_NAME_VANILLA;

    const currentVersion = installation?.version ?? null;
    let latestVersion = null;
    if (!version) {
        latestVersion = currentVersion;
    } else if (client === CLIENT_NAME_VANILLA) {
        latestVersion = (version as IRobloxVersion).version;
    } else if (client === CLIENT_NAME_MACSPLOIT) {
        latestVersion = (version as IMacsploitVersion).relVersion;
    } else if (client === CLIENT_NAME_OPIUMWARE) {
        latestVersion = (version as IOpiumwareVersion).CurrentVersion;
    }

    const style: React.CSSProperties = {
        display: "flex",
        flexDirection: "column",
        gap: 4,
        flex: 1,
        height: "fit-content",
        padding: 12,
        border: "1px solid #FFFFFF20",
        borderRadius: 12,
        alignItems: "center",
    };

    const containerStyle: React.CSSProperties = {
        display: "flex",
        gap: 12,
        alignItems: "center",
    };

    const buttonContainerStyle: React.CSSProperties = {
        display: "flex",
        width: "100%",
        gap: 6,
        marginTop: 8,
    };

    return (
        <div style={style}>
            <div style={containerStyle}>
                <Text>{children}</Text>
                {installation && currentVersion === CUSTOM_INSTALL_VERSION ? (
                    <div title="The version cannot be fully tracked because this client was installed with a custom command.">
                        <Status color="gray">ⓘ Custom</Status>
                    </div>
                ) : (
                    <Status
                        color={
                            installation
                                ? currentVersion === latestVersion
                                    ? "green"
                                    : "orange"
                                : "red"
                        }
                    >
                        {installation && currentVersion
                            ? `v${currentVersion.replace("Version-", "").replace("v", "")}`
                            : STATUS_NOT_INSTALLED}
                    </Status>
                )}
            </div>
            <Thumbnail thumbnail={thumbnail} size={72} href={href} />
            <div style={buttonContainerStyle}>
                {installation ? (
                    currentVersion === latestVersion ? (
                        <Button
                            variant="settings"
                            color="blue"
                            onClick={() => onInstall(client)}
                        >
                            Reinstall
                        </Button>
                    ) : (
                        <Button
                            variant="settings"
                            color="green"
                            onClick={() => onInstall(client)}
                        >
                            Update
                        </Button>
                    )
                ) : (
                    <Button
                        variant="settings"
                        color="blue"
                        onClick={() => onInstall(client)}
                    >
                        Install
                    </Button>
                )}
                {onInstallSilicon && (
                    <div title="Install Silicon (custom command)">
                        <Button
                            variant="settings"
                            color="blue"
                            style={{ maxWidth: 30 }} // square
                            icon={
                                <img
                                    src="/silicon.png"
                                    alt="Apple Silicon"
                                    style={{
                                        width: 20,
                                        height: 20,
                                        borderRadius: 4,
                                    }}
                                />
                            }
                            onClick={onInstallSilicon}
                        />
                    </div>
                )}
                {onSetKey && (
                    <Button
                        variant="settings"
                        color="blue"
                        style={{ maxWidth: 50 }}
                        onClick={onSetKey}
                    >
                        Key
                    </Button>
                )}
                {installation && (
                    <Button
                        variant="settings"
                        color="red"
                        style={{ maxWidth: 30 }} // square
                        icon={<TrashIcon />}
                        onClick={() => onRemove(client)}
                    />
                )}
            </div>
        </div>
    );
}
