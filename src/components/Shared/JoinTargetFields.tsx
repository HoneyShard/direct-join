import type { CSSProperties } from "react";
import { UI_STYLES } from "../../constants/ui";
import {
    type JoinFormFields,
    looksLikePrivateServerLink,
    normalizePrivateLinkFields,
} from "../../utils/join";

interface Props {
    value: JoinFormFields;
    onChange: (next: JoinFormFields) => void;
    /** Adds the "Same as joiner" option used by the rejoiner. */
    allowSame?: boolean;
    methodLabel?: string;
}

/**
 * Shared editor for a join/rejoin target. The method decides which fields are
 * sent to the launcher; hidden fields are kept so toggling back restores them.
 */
export default function JoinTargetFields({
    value,
    onChange,
    allowSame = false,
    methodLabel = "Join method",
}: Props) {
    function set<K extends keyof JoinFormFields>(
        key: K,
        next: JoinFormFields[K],
    ) {
        onChange({ ...value, [key]: next });
    }

    const showFields = value.method !== "same";

    return (
        <div style={containerStyle}>
            <div style={fieldStyle}>
                <span style={labelStyle}>{methodLabel}</span>
                <select
                    style={selectStyle}
                    value={value.method}
                    onChange={(event) => {
                        const method = event.target
                            .value as JoinFormFields["method"];
                        onChange(
                            normalizePrivateLinkFields({
                                ...value,
                                method,
                            }),
                        );
                    }}
                >
                    {allowSame && <option value="same">Same as joiner</option>}
                    <option value="place">Any server (Place ID)</option>
                    <option value="job">Specific server (Job ID)</option>
                    <option value="private">Private server link</option>
                </select>
            </div>

            {showFields && (
                <>
                    <div style={fieldStyle}>
                        <span style={labelStyle}>
                            {value.method === "private"
                                ? "Place ID (optional if the link includes it)"
                                : "Place ID (optional)"}
                        </span>
                        <input
                            style={inputStyle}
                            placeholder="e.g. 920587237"
                            value={value.placeId}
                            onChange={(event) => {
                                const next = event.target.value;
                                if (
                                    value.method === "private" &&
                                    looksLikePrivateServerLink(next)
                                ) {
                                    onChange({
                                        ...value,
                                        placeId: "",
                                        privateServerLink: next,
                                    });
                                } else {
                                    set("placeId", next);
                                }
                            }}
                        />
                    </div>

                    {value.method === "job" && (
                        <div style={fieldStyle}>
                            <span style={labelStyle}>Server Job ID</span>
                            <input
                                style={inputStyle}
                                placeholder="e.g. 7d3f..."
                                value={value.jobId}
                                onChange={(event) =>
                                    set("jobId", event.target.value)
                                }
                            />
                        </div>
                    )}

                    {value.method === "private" && (
                        <div style={fieldStyle}>
                            <span style={labelStyle}>Private server link</span>
                            <input
                                style={inputStyle}
                                placeholder="https://www.roblox.com/games/...?... or share link"
                                value={value.privateServerLink}
                                onChange={(event) =>
                                    set("privateServerLink", event.target.value)
                                }
                            />
                            <span style={hintStyle}>
                                Paste an old private-server link, a
                                roblox.com/share link, or just its link code.
                            </span>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}

const containerStyle: CSSProperties = {
    display: "flex",
    flexDirection: "column",
    gap: UI_STYLES.SPACING.MEDIUM,
};

const fieldStyle: CSSProperties = {
    display: "flex",
    flexDirection: "column",
    gap: 2,
    minWidth: 0,
};

const labelStyle: CSSProperties = {
    paddingLeft: 2,
    color: UI_STYLES.COLORS.TEXT_MEDIUM,
    fontFamily: UI_STYLES.TYPOGRAPHY.FONT_FAMILY_AVENIR,
    fontSize: UI_STYLES.TYPOGRAPHY.FONT_SIZE_SMALL,
    fontWeight: UI_STYLES.TYPOGRAPHY.FONT_WEIGHT_MEDIUM,
};

const hintStyle: CSSProperties = {
    paddingLeft: 2,
    color: UI_STYLES.COLORS.TEXT_MEDIUM,
    fontFamily: UI_STYLES.TYPOGRAPHY.FONT_FAMILY_AVENIR,
    fontSize: UI_STYLES.TYPOGRAPHY.FONT_SIZE_SMALL,
    fontWeight: UI_STYLES.TYPOGRAPHY.FONT_WEIGHT_NORMAL,
    opacity: 0.8,
};

const inputStyle: CSSProperties = {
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

const selectStyle: CSSProperties = {
    ...inputStyle,
    cursor: "pointer",
};
