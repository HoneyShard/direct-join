import type { IRejoinSettings, JoinMethod } from "../types/join";
import type { ILaunchTarget } from "../types/state";

export interface JoinSettingsSource {
    placeId?: number | null;
    jobId?: string | null;
    privateServerLink?: string | null;
    joinMethod?: JoinMethod | null;
    rejoin?: IRejoinSettings | null;
}

export function trimToNull(value: string | null | undefined): string | null {
    const trimmed = value?.trim();
    return trimmed ? trimmed : null;
}

/** Existing profiles predate joinMethod, so infer it from what they stored. */
export function inferJoinMethod(source: JoinSettingsSource): JoinMethod {
    if (source.joinMethod) return source.joinMethod;
    if (trimToNull(source.privateServerLink)) return "private";
    if (trimToNull(source.jobId)) return "job";
    return "place";
}

/**
 * Builds the wire target for a normal launch. Only the fields belonging to the
 * selected method are sent, so a stale job id cannot override a private link.
 */
export function resolveJoinTarget(source: JoinSettingsSource): ILaunchTarget {
    const method = inferJoinMethod(source);
    return {
        placeId: source.placeId ?? null,
        jobId: method === "job" ? trimToNull(source.jobId) : null,
        privateServerLink:
            method === "private" ? trimToNull(source.privateServerLink) : null,
    };
}

/** Builds the target used by auto relaunch / the group relaunch timer. */
export function resolveRejoinTarget(source: JoinSettingsSource): ILaunchTarget {
    const rejoin = source.rejoin;
    if (!rejoin || rejoin.method === "same") {
        return resolveJoinTarget(source);
    }
    return resolveJoinTarget({
        placeId: rejoin.placeId,
        jobId: rejoin.jobId,
        privateServerLink: rejoin.privateServerLink,
        joinMethod: rejoin.method,
    });
}

export interface PrivateServerInputInfo {
    /** New-style https://www.roblox.com/share?code=...&type=Server link. */
    isShareLink: boolean;
    /** Place id embedded in an old-style private server / game URL. */
    placeId: number | null;
    /** Link/access code present in the input. */
    hasCode: boolean;
    /** Just the opaque code, no URL around it. */
    isBareCode: boolean;
}

const SHARE_LINK = /roblox\.com\/share\b/i;
const SHARE_CODE = /[?&]code=([A-Za-z0-9_-]+)/;
const PRIVATE_LINK_PARAM = /(?:privateServerLinkCode|linkCode|accessCode)=/i;
const PLACE_IN_URL =
    /(?:roblox\.com\/(?:[a-z]{2,3}(?:-[a-z]{2,4})?\/)?games\/|placeId=)(\d+)/i;
const LINK_CODE = /(?:privateServerLinkCode|linkCode)=([A-Za-z0-9_-]+)/i;
const ACCESS_CODE = /accessCode=([A-Za-z0-9_-]+)/i;

/** True when the text is a private-server URL (old or share link). */
export function looksLikePrivateServerLink(input: string): boolean {
    return PRIVATE_LINK_PARAM.test(input) || SHARE_LINK.test(input);
}

/**
 * A private link pasted into the place-id box is moved to the link field so
 * users don't have to know which field is which.
 */
export function normalizePrivateLinkFields(
    fields: JoinFormFields,
): JoinFormFields {
    if (fields.method !== "private") return fields;
    const placeId = fields.placeId.trim();
    if (
        !fields.privateServerLink.trim() &&
        looksLikePrivateServerLink(placeId)
    ) {
        return { ...fields, placeId: "", privateServerLink: placeId };
    }
    return fields;
}

/** Inspects a pasted private server link so the UI can validate it early. */
export function inspectPrivateServerInput(
    input: string,
): PrivateServerInputInfo {
    const trimmed = input.trim();
    const isShareLink = SHARE_LINK.test(trimmed) && SHARE_CODE.test(trimmed);
    const placeMatch = PLACE_IN_URL.exec(trimmed);
    const isBareCode = trimmed.length > 0 && /^[A-Za-z0-9_-]+$/.test(trimmed);

    return {
        isShareLink,
        placeId: placeMatch ? Number(placeMatch[1]) : null,
        hasCode:
            isBareCode ||
            LINK_CODE.test(trimmed) ||
            ACCESS_CODE.test(trimmed) ||
            isShareLink,
        isBareCode,
    };
}

export interface JoinFormFields {
    method: JoinMethod | "same";
    placeId: string;
    jobId: string;
    privateServerLink: string;
}

/**
 * Validates the modal's text fields. Returns null when valid, otherwise a
 * human readable error prefixed with the section label.
 */
export function validateJoinFields(
    fields: JoinFormFields,
    label: string,
): string | null {
    if (fields.method === "same") return null;

    const normalized = normalizePrivateLinkFields(fields);
    const placeId = normalized.placeId.trim();
    const jobId = normalized.jobId.trim();
    const link = normalized.privateServerLink.trim();

    if (placeId && !/^\d+$/.test(placeId)) {
        return `${label}: Place ID must be a number.`;
    }

    if (fields.method === "job") {
        if (!placeId)
            return `${label}: Place ID is required for Job ID joining.`;
        if (!jobId) return `${label}: Job ID is required.`;
        return null;
    }

    if (fields.method === "private") {
        if (!link) return `${label}: Private server link is required.`;

        const info = inspectPrivateServerInput(link);
        if (!info.hasCode) {
            return `${label}: Could not find a private server link code in that input.`;
        }
        // Share links resolve their place id from Roblox; bare/old links may not.
        if (!info.isShareLink && !info.placeId && !placeId) {
            return `${label}: This link has no Place ID, so add one above.`;
        }
    }

    return null;
}
