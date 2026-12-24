import { motion } from "motion/react";
import type { CSSProperties } from "react";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { UI_STYLES } from "../../constants/ui";
import type { IEditProfileModalProps } from "../../types/editProfileModal";
import type { IRejoinSettings, JoinMethod } from "../../types/join";
import { DEFAULT_AUTO_RELAUNCH } from "../../types/profile";
import { updateProfile } from "../../utils";
import {
    inferJoinMethod,
    type JoinFormFields,
    normalizePrivateLinkFields,
    validateJoinFields,
} from "../../utils/join";
import { showErrorModal } from "../../utils/modal";
import Input from "../EditProfileModal/Input";
import Text from "../EditProfileModal/Text";
import Title from "../EditProfileModal/Title";
import Button from "../Shared/Button";
import JoinTargetFields from "../Shared/JoinTargetFields";

export default function RelaunchModal({
    profile,
    destruct,
}: IEditProfileModalProps) {
    const minutesRef =
        useRef<[string, React.Dispatch<React.SetStateAction<string>>]>(null);
    const initial = profile.autoRelaunch ?? DEFAULT_AUTO_RELAUNCH;
    const [onCrash, setOnCrash] = useState(initial.onCrash);
    const [onOffline, setOnOffline] = useState(initial.onOffline);
    const [join, setJoin] = useState<JoinFormFields>(() => ({
        method: inferJoinMethod(profile),
        placeId: profile.placeId?.toString() ?? "",
        jobId: profile.jobId ?? "",
        privateServerLink: profile.privateServerLink ?? "",
    }));
    const [rejoin, setRejoin] = useState<JoinFormFields>(() => ({
        method: profile.rejoin?.method ?? "same",
        placeId: profile.rejoin?.placeId?.toString() ?? "",
        jobId: profile.rejoin?.jobId ?? "",
        privateServerLink: profile.rejoin?.privateServerLink ?? "",
    }));

    function toNumber(text: string): number | null {
        const trimmed = text.trim();
        return trimmed ? Number(trimmed) : null;
    }

    async function save() {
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
        const minutesText = minutesRef.current?.[0].trim() ?? "";
        if (minutesText && !/^\d+$/.test(minutesText)) {
            showErrorModal(
                "Invalid restart interval",
                "Force restart interval must be a whole number of minutes.",
            );
            return;
        }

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

        await updateProfile({
            ...profile,
            joinMethod: joinFields.method as JoinMethod,
            placeId: toNumber(joinFields.placeId),
            jobId: joinFields.jobId.trim() || null,
            privateServerLink: joinFields.privateServerLink.trim() || null,
            rejoin: nextRejoin,
            autoRelaunch: {
                onCrash,
                onOffline,
                forceRestartMinutes: minutesText ? Number(minutesText) : 0,
            },
        });
        destruct();
    }

    const style: CSSProperties = {
        position: "fixed",
        top: "50%",
        left: "50%",
        display: "flex",
        flexDirection: "column",
        gap: UI_STYLES.SPACING.MEDIUM,
        minWidth: UI_STYLES.DIMENSIONS.MODAL_MIN_WIDTH,
        maxHeight: "calc(100vh - 32px)",
        overflowY: "auto",
        padding: UI_STYLES.SPACING.XLARGE,
        backgroundColor: UI_STYLES.COLORS.BACKGROUND_DARK,
        border: `1px solid ${UI_STYLES.COLORS.BORDER}`,
        borderRadius: UI_STYLES.DIMENSIONS.MODAL_BORDER_RADIUS,
        zIndex: 100,
    };

    const sectionStyle: CSSProperties = {
        display: "flex",
        flexDirection: "column",
        gap: UI_STYLES.SPACING.MEDIUM,
        padding: UI_STYLES.SPACING.MEDIUM,
        border: `1px solid ${UI_STYLES.COLORS.BORDER}`,
        borderRadius: UI_STYLES.SPACING.MEDIUM,
    };

    const sectionTitleStyle: CSSProperties = {
        color: UI_STYLES.COLORS.TEXT_BRIGHT,
        fontFamily: UI_STYLES.TYPOGRAPHY.FONT_FAMILY_AVENIR,
        fontSize: UI_STYLES.TYPOGRAPHY.FONT_SIZE_NORMAL,
        fontWeight: UI_STYLES.TYPOGRAPHY.FONT_WEIGHT_BOLD,
    };

    const checkStyle: CSSProperties = {
        display: "flex",
        alignItems: "center",
        gap: UI_STYLES.SPACING.MEDIUM,
        padding: `${UI_STYLES.SPACING.TINY}px ${UI_STYLES.SPACING.XLARGE}px`,
        color: UI_STYLES.COLORS.TEXT_BRIGHT,
        fontFamily: UI_STYLES.TYPOGRAPHY.FONT_FAMILY_AVENIR,
        fontSize: UI_STYLES.TYPOGRAPHY.FONT_SIZE_NORMAL,
    };

    const buttonContainerStyle: CSSProperties = {
        display: "flex",
        gap: UI_STYLES.SPACING.MEDIUM,
        marginTop: UI_STYLES.SPACING.TINY,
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
                <Title>Relaunch Settings</Title>
                <div style={sectionStyle}>
                    <span style={sectionTitleStyle}>Joiner</span>
                    <JoinTargetFields value={join} onChange={setJoin} />
                </div>
                <div style={sectionStyle}>
                    <span style={sectionTitleStyle}>
                        Rejoiner (auto relaunch)
                    </span>
                    <JoinTargetFields
                        value={rejoin}
                        onChange={setRejoin}
                        allowSame
                        methodLabel="Rejoin method"
                    />
                </div>
                <div>
                    <Text>Force restart every N minutes. (0 = off)</Text>
                    <Input
                        ref={minutesRef}
                        placeholder="0"
                        defaultValue={initial.forceRestartMinutes.toString()}
                    />
                </div>
                <label style={checkStyle}>
                    <input
                        type="checkbox"
                        checked={onCrash}
                        onChange={(e) => setOnCrash(e.target.checked)}
                    />
                    Relaunch on crash
                </label>
                <label style={checkStyle}>
                    <input
                        type="checkbox"
                        checked={onOffline}
                        onChange={(e) => setOnOffline(e.target.checked)}
                    />
                    Relaunch when offline
                </label>
                <div style={buttonContainerStyle}>
                    <Button variant="modal" onClick={destruct}>
                        Cancel
                    </Button>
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
