import { motion } from "motion/react";
import type { CSSProperties } from "react";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { UI_STYLES } from "../../constants/ui";
import { useConfigStore, useStore } from "../../store";
import type { IGroup } from "../../types/group";
import type { IRejoinSettings } from "../../types/join";
import { deleteGroup, saveGroup } from "../../utils/groups";
import {
    inferJoinMethod,
    type JoinFormFields,
    normalizePrivateLinkFields,
    validateJoinFields,
} from "../../utils/join";
import { showConfirmationModal, showErrorModal } from "../../utils/modal";
import { scaledPx } from "../../utils/scale";
import Input from "../EditProfileModal/Input";
import Text from "../EditProfileModal/Text";
import Title from "../EditProfileModal/Title";
import Thumbnail from "../Main/Thumbnail";
import Button from "../Shared/Button";
import JoinTargetFields from "../Shared/JoinTargetFields";

interface Props {
    group?: IGroup | null;
    destruct: () => void;
}

export default function GroupModal({ group, destruct }: Props) {
    const store = useStore();
    const config = useConfigStore();
    const nameRef =
        useRef<[string, React.Dispatch<React.SetStateAction<string>>]>(null);
    const forceRestartRef =
        useRef<[string, React.Dispatch<React.SetStateAction<string>>]>(null);
    const [client, setClient] = useState(group?.client ?? "");
    const [join, setJoin] = useState<JoinFormFields>(() => ({
        method: inferJoinMethod(group ?? {}),
        placeId: group?.placeId?.toString() ?? "",
        jobId: group?.jobId ?? "",
        privateServerLink: group?.privateServerLink ?? "",
    }));
    const [rejoin, setRejoin] = useState<JoinFormFields>(() => ({
        method: group?.rejoin?.method ?? "same",
        placeId: group?.rejoin?.placeId?.toString() ?? "",
        jobId: group?.rejoin?.jobId ?? "",
        privateServerLink: group?.rejoin?.privateServerLink ?? "",
    }));
    const [selected, setSelected] = useState<Set<string>>(
        () => new Set(group?.profileIds ?? []),
    );
    const selectedCount = store.profiles.filter((profile) =>
        selected.has(profile.id),
    ).length;
    const missingClient =
        group?.client &&
        !config.config.clients.some(
            (installed) => installed.name === group.client,
        )
            ? group.client
            : null;

    function toggleProfile(id: string) {
        setSelected((previous) => {
            const next = new Set(previous);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }

    function selectAll() {
        setSelected(new Set(store.profiles.map((profile) => profile.id)));
    }

    function clearAll() {
        setSelected(new Set());
    }

    async function save() {
        const name = nameRef.current?.[0].trim() ?? "";
        const forceRestartText = forceRestartRef.current?.[0].trim() ?? "";
        const joinFields = normalizePrivateLinkFields(join);
        const rejoinFields = normalizePrivateLinkFields(rejoin);

        const joinError = validateJoinFields(joinFields, "Joiner");
        if (joinError) {
            showErrorModal("Invalid Joiner settings", joinError);
            return;
        }
        const rejoinError = validateJoinFields(rejoinFields, "Rejoiner");
        if (rejoinError) {
            showErrorModal("Invalid Rejoiner settings", rejoinError);
            return;
        }
        if (forceRestartText && !/^\d+$/.test(forceRestartText)) {
            showErrorModal(
                "Invalid restart interval",
                "Force relaunch interval must be a whole number of minutes.",
            );
            return;
        }

        const toNumber = (text: string) => {
            const trimmed = text.trim();
            return trimmed ? Number(trimmed) : null;
        };
        const nextRejoin: IRejoinSettings | null =
            rejoinFields.method === "same"
                ? null
                : {
                      method: rejoinFields.method,
                      placeId: toNumber(rejoinFields.placeId),
                      jobId: rejoinFields.jobId.trim() || null,
                      privateServerLink:
                          rejoinFields.privateServerLink.trim() || null,
                  };

        const newGroup: IGroup = {
            id: group?.id ?? Date.now().toString(36),
            name: name || "New Group",
            profileIds: store.profiles
                .filter((profile) => selected.has(profile.id))
                .map((profile) => profile.id),
            joinMethod:
                joinFields.method === "same" ? "place" : joinFields.method,
            placeId: toNumber(joinFields.placeId),
            jobId: joinFields.jobId.trim() || null,
            privateServerLink: joinFields.privateServerLink.trim() || null,
            rejoin: nextRejoin,
            client: client || null,
            forceRestartMinutes: forceRestartText
                ? Number(forceRestartText)
                : 0,
        };

        const saved = await saveGroup(newGroup);
        if (saved) destruct();
    }

    function remove() {
        if (!group) return;

        showConfirmationModal(
            "Delete Group",
            `Are you sure you want to delete '${group.name}'?`,
            async () => {
                const removed = await deleteGroup(group.id);
                if (removed) destruct();
            },
        );
    }

    const style: CSSProperties = {
        position: "fixed",
        top: "calc(50% + 24px)",
        left: "50%",
        display: "flex",
        flexDirection: "column",
        width: `min(${scaledPx(420)}, calc(100vw - 32px))`,
        maxHeight: "calc(100vh - 76px)",
        overflowY: "auto",
        scrollbarWidth: "thin",
        scrollbarColor: "#FFFFFF40 transparent",
        padding: UI_STYLES.SPACING.XLARGE,
        boxSizing: "border-box",
        backgroundColor: UI_STYLES.COLORS.BACKGROUND_DARK,
        border: `1px solid ${UI_STYLES.COLORS.BORDER}`,
        borderRadius: UI_STYLES.DIMENSIONS.MODAL_BORDER_RADIUS,
        zIndex: 100,
    };

    const fieldsStyle: CSSProperties = {
        display: "flex",
        flexDirection: "column",
        gap: UI_STYLES.SPACING.MEDIUM,
        marginTop: UI_STYLES.SPACING.MEDIUM,
    };

    const joinBlockStyle: CSSProperties = {
        display: "flex",
        flexDirection: "column",
        gap: UI_STYLES.SPACING.MEDIUM,
        padding: UI_STYLES.SPACING.MEDIUM,
        border: `1px solid ${UI_STYLES.COLORS.BORDER}`,
        borderRadius: UI_STYLES.SPACING.MEDIUM,
    };

    const fieldStyle: CSSProperties = {
        display: "flex",
        flex: 1,
        flexDirection: "column",
        gap: 2,
        minWidth: 0,
    };

    const labelStyle: CSSProperties = {
        paddingLeft: 2,
        color: UI_STYLES.COLORS.TEXT_MEDIUM,
        fontFamily: UI_STYLES.TYPOGRAPHY.FONT_FAMILY_AVENIR,
        fontSize: scaledPx(11),
        fontWeight: UI_STYLES.TYPOGRAPHY.FONT_WEIGHT_MEDIUM,
    };

    const sectionLabelStyle: CSSProperties = {
        ...labelStyle,
        color: UI_STYLES.COLORS.TEXT_BRIGHT,
        fontWeight: UI_STYLES.TYPOGRAPHY.FONT_WEIGHT_BOLD,
    };

    const selectStyle: CSSProperties = {
        padding: `6px ${UI_STYLES.SPACING.MEDIUM}px`,
        backgroundColor: UI_STYLES.COLORS.BACKGROUND_LIGHT,
        color: UI_STYLES.COLORS.TEXT_BRIGHT,
        border: 0,
        borderRadius: UI_STYLES.SPACING.MEDIUM,
        outline: 0,
        fontFamily: UI_STYLES.TYPOGRAPHY.FONT_FAMILY_AVENIR,
        fontSize: UI_STYLES.TYPOGRAPHY.FONT_SIZE_NORMAL,
        fontWeight: UI_STYLES.TYPOGRAPHY.FONT_WEIGHT_NORMAL,
    };

    const accountsHeaderStyle: CSSProperties = {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: UI_STYLES.SPACING.MEDIUM,
        marginTop: UI_STYLES.SPACING.MEDIUM,
    };

    const accountButtonsStyle: CSSProperties = {
        display: "flex",
        gap: UI_STYLES.SPACING.TINY,
    };

    const listStyle: CSSProperties = {
        display: "flex",
        flexDirection: "column",
        gap: 2,
        maxHeight: 116,
        marginTop: UI_STYLES.SPACING.TINY,
        overflowY: "auto",
        scrollbarWidth: "thin",
        scrollbarColor: "#FFFFFF40 transparent",
    };

    const checkStyle: CSSProperties = {
        display: "flex",
        alignItems: "center",
        gap: UI_STYLES.SPACING.MEDIUM,
        minHeight: 26,
        color: UI_STYLES.COLORS.TEXT_BRIGHT,
        fontFamily: UI_STYLES.TYPOGRAPHY.FONT_FAMILY_AVENIR,
        fontSize: UI_STYLES.TYPOGRAPHY.FONT_SIZE_SMALL,
        cursor: "pointer",
    };

    const buttonContainerStyle: CSSProperties = {
        display: "flex",
        gap: UI_STYLES.SPACING.MEDIUM,
        marginTop: UI_STYLES.SPACING.MEDIUM,
    };

    const blurStyle: CSSProperties = {
        position: "fixed",
        top: 0,
        left: 0,
        width: "100vw",
        height: "100vh",
        backdropFilter: "blur(4px)",
        zIndex: 90,
    };

    return createPortal(
        <>
            <motion.div
                initial={{ opacity: 0, scale: 0.95, x: "-50%", y: "-50%" }}
                animate={{ opacity: 1, scale: 1, x: "-50%", y: "-50%" }}
                exit={{ opacity: 0, scale: 0.95, x: "-50%", y: "-50%" }}
                transition={{ duration: 0.2 }}
                style={style}
            >
                <Title>{group ? "Edit Group" : "Create Group"}</Title>
                <div style={fieldsStyle}>
                    <div style={fieldStyle}>
                        <span style={labelStyle}>Group name</span>
                        <Input
                            ref={nameRef}
                            placeholder="e.g. Farm Accounts"
                            defaultValue={group?.name ?? ""}
                        />
                    </div>
                    <div style={joinBlockStyle}>
                        <span style={sectionLabelStyle}>Joiner</span>
                        <JoinTargetFields value={join} onChange={setJoin} />
                    </div>
                    <div style={fieldStyle}>
                        <span style={labelStyle}>Client (optional)</span>
                        <select
                            style={selectStyle}
                            value={client}
                            onChange={(event) => setClient(event.target.value)}
                        >
                            <option value="">
                                Active client
                                {config.config.client
                                    ? ` (${config.config.client})`
                                    : ""}
                            </option>
                            {config.config.clients.map((installed) => (
                                <option
                                    key={installed.name}
                                    value={installed.name}
                                >
                                    {installed.name}
                                </option>
                            ))}
                            {missingClient && (
                                <option value={missingClient}>
                                    {missingClient} (not installed)
                                </option>
                            )}
                        </select>
                    </div>
                    <div style={joinBlockStyle}>
                        <span style={sectionLabelStyle}>
                            Rejoiner (group auto relaunch)
                        </span>
                        <JoinTargetFields
                            value={rejoin}
                            onChange={setRejoin}
                            allowSame
                            methodLabel="Rejoin method"
                        />
                    </div>
                    <div style={fieldStyle}>
                        <span style={labelStyle}>
                            Force relaunch every N minutes (0 = off)
                        </span>
                        <Input
                            ref={forceRestartRef}
                            placeholder="0"
                            defaultValue={
                                group?.forceRestartMinutes?.toString() ?? "0"
                            }
                        />
                    </div>
                </div>
                <div style={accountsHeaderStyle}>
                    <span style={labelStyle}>
                        Accounts ({selectedCount}/{store.profiles.length})
                    </span>
                    <div style={accountButtonsStyle}>
                        <SmallButton onClick={selectAll}>All</SmallButton>
                        <SmallButton onClick={clearAll}>Clear</SmallButton>
                    </div>
                </div>
                <div style={listStyle}>
                    {store.profiles.length === 0 ? (
                        <Text>No accounts yet.</Text>
                    ) : (
                        store.profiles.map((profile) => (
                            <label key={profile.id} style={checkStyle}>
                                <input
                                    type="checkbox"
                                    checked={selected.has(profile.id)}
                                    onChange={() => toggleProfile(profile.id)}
                                />
                                {profile.thumbnail && (
                                    <Thumbnail
                                        thumbnail={profile.thumbnail}
                                        size={22}
                                    />
                                )}
                                <span>
                                    {profile.name ?? `Profile: ${profile.id}`} (
                                    {profile.username})
                                </span>
                            </label>
                        ))
                    )}
                </div>
                <div style={buttonContainerStyle}>
                    <Button variant="modal" onClick={destruct}>
                        Cancel
                    </Button>
                    {group && (
                        <Button variant="modal" onClick={remove}>
                            Delete
                        </Button>
                    )}
                    <Button variant="modal" onClick={save}>
                        Save
                    </Button>
                </div>
            </motion.div>
            <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                style={blurStyle}
            />
        </>,
        document.body,
    );
}

interface SmallButtonProps {
    onClick: () => void;
    children: React.ReactNode;
}

function SmallButton({ onClick, children }: SmallButtonProps) {
    const style: CSSProperties = {
        height: 24,
        padding: "0 8px",
        backgroundColor: UI_STYLES.COLORS.BACKGROUND_MEDIUM,
        border: `1px solid ${UI_STYLES.COLORS.BORDER}`,
        borderRadius: UI_STYLES.SPACING.MEDIUM,
        color: UI_STYLES.COLORS.TEXT_BRIGHT,
        fontFamily: UI_STYLES.TYPOGRAPHY.FONT_FAMILY_AVENIR,
        fontSize: 11,
        fontWeight: UI_STYLES.TYPOGRAPHY.FONT_WEIGHT_BOLD,
        cursor: "pointer",
    };

    return (
        <motion.button
            type="button"
            style={style}
            onClick={onClick}
            whileTap={{ scale: 0.96 }}
            transition={{ duration: 0.1 }}
        >
            {children}
        </motion.button>
    );
}
