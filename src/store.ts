import { create } from "zustand";
import type { IConfig } from "./types/config";
import type { IGroup } from "./types/group";
import type { IModal } from "./types/modal";
import type { IProfile } from "./types/profile";
import type { IState } from "./types/state";
import type {
    IMacsploitVersion,
    IOpiumwareVersion,
    IRobloxVersion,
} from "./types/version";

export interface StoreState {
    profiles: IProfile[];
    states: IState[];
    /** Latest Roblox presence per profile (0 offline, 1 online, 2 in game). */
    presences: Record<string, number>;
    addProfile: (profile: IProfile) => void;
    updateProfile: (profile: IProfile) => void;
    removeProfile: (id: string) => void;
    updateState: (state: IState) => void;
    setPresence: (profileId: string, presence: number) => void;
    selectedIndex: number | null;
    setSelectedIndex: (index: number | null) => void;
}

export const useStore = create<StoreState>()((set) => ({
    profiles: [],
    states: [],
    presences: {},
    setPresence: (profileId, presence) =>
        set((state) => {
            if (state.presences[profileId] === presence) return state;
            return {
                presences: { ...state.presences, [profileId]: presence },
            };
        }),
    addProfile: (profile) =>
        set((state) => ({
            profiles: [...state.profiles, profile],
            states: [
                ...state.states,
                {
                    profileId: profile.id,
                    connected: false,
                    pid: null,
                    client: null,
                    port: null,
                },
            ],
        })),
    updateProfile: (newProfile) =>
        set((state) => ({
            profiles: state.profiles.map((p) =>
                p.id === newProfile.id ? newProfile : p,
            ),
        })),
    removeProfile: (id) =>
        set((state) => {
            const presences = { ...state.presences };
            delete presences[id];
            return {
                profiles: state.profiles.filter((profile) => profile.id !== id),
                states: state.states.filter((state) => state.profileId !== id),
                presences,
            };
        }),
    updateState: (newState) =>
        set((state) => {
            if (!state.states.some((s) => s.profileId === newState.profileId)) {
                return { states: [...state.states, newState] };
            }

            return {
                states: state.states.map((s) => {
                    if (s.profileId !== newState.profileId) return s;
                    // The launch result can arrive after the client_open event for
                    // the same process; never downgrade an observed connection.
                    if (
                        s.pid === newState.pid &&
                        s.connected &&
                        !newState.connected
                    ) {
                        return s;
                    }
                    return newState;
                }),
            };
        }),
    selectedIndex: null,
    setSelectedIndex: (index) => set(() => ({ selectedIndex: index })),
}));

export interface ModalState {
    modals: IModal[];
    add: (modal: IModal) => void;
    remove: (id: string) => void;
    update: (id: string, updates: Partial<IModal>) => void;
}

export const useModalStore = create<ModalState>()((set) => ({
    modals: [],
    add: (modal) => set((state) => ({ modals: [modal, ...state.modals] })),
    remove: (id) =>
        set((state) => ({
            modals: state.modals.filter((modal) => modal.id !== id),
        })),
    update: (id, updates) =>
        set((state) => ({
            modals: state.modals.map((modal) =>
                modal.id === id ? { ...modal, ...updates } : modal,
            ),
        })),
}));

export interface ConfigState {
    config: IConfig;
    setConfig: (config: IConfig) => void;
}

export const useConfigStore = create<ConfigState>()((set) => ({
    config: { client: null, clients: [], decompiler: "medal" },
    setConfig: (config) => set(() => ({ config })),
}));

export interface VersionState {
    roblox: IRobloxVersion;
    macsploit: IMacsploitVersion;
    opiumware: IOpiumwareVersion;
    setRoblox: (version: IRobloxVersion) => void;
    setMacsploit: (version: IMacsploitVersion) => void;
    setOpiumware: (version: IOpiumwareVersion) => void;
}

export const useVersionStore = create<VersionState>()((set) => ({
    roblox: {
        version: "",
        clientVersionUpload: "",
        bootstrapperVersion: "",
    },
    macsploit: {
        clientVersionUpload: "",
        appVersion: "",
        clientVersion: "",
        relVersion: "",
        channel: "",
        changelog: "",
    },
    opiumware: {
        CurrentVersion: "",
        SupportedRobloxVersion: "",
        Changelog: "",
        RequiredUpd: false,
    },
    setRoblox: (version) => set(() => ({ roblox: version })),
    setMacsploit: (version) => set(() => ({ macsploit: version })),
    setOpiumware: (version) => set(() => ({ opiumware: version })),
}));

export type ViewMode = "standard" | "compact";

export interface ViewState {
    mode: ViewMode;
    setMode: (mode: ViewMode) => void;
    toggleMode: () => void;
}

export const VIEW_MODE_KEY = "raptor-view-mode";

function initialViewMode(): ViewMode {
    try {
        const stored = localStorage.getItem(VIEW_MODE_KEY);
        if (stored === "standard" || stored === "compact") return stored;
    } catch {
        // localStorage may be unavailable; the standard layout still works.
    }
    return "standard";
}

function persistViewMode(mode: ViewMode) {
    try {
        localStorage.setItem(VIEW_MODE_KEY, mode);
    } catch {
        // A storage failure should not affect switching layouts.
    }
}

export const useViewStore = create<ViewState>()((set) => ({
    mode: initialViewMode(),
    setMode: (mode) => {
        persistViewMode(mode);
        set(() => ({ mode }));
    },
    toggleMode: () =>
        set((state) => {
            const mode: ViewMode =
                state.mode === "standard" ? "compact" : "standard";
            persistViewMode(mode);
            return { mode };
        }),
}));

export interface TabState {
    tab: number;
    tabCount: number;
    setTab: (tab: number) => void;
}

export const useTabStore = create<TabState>()((set) => ({
    tab: 0,
    tabCount: 2,
    setTab: (tab) => set(() => ({ tab })),
}));

export interface ExecutorUIState {
    open: boolean;
    selectedPort: number | null;
    width: number;
    setOpen: (open: boolean) => void;
    setSelectedPort: (port: number | null) => void;
    setWidth: (width: number) => void;
    show: (port: number) => void;
}

export const EXECUTOR_PANEL_MIN_WIDTH = 260;
export const EXECUTOR_PANEL_MAX_WIDTH = 2400;
export const EXECUTOR_PANEL_DEFAULT_WIDTH = 320;
export const EXECUTOR_PANEL_WIDTH_KEY = "raptor-executor-panel-width";

function initialExecutorWidth() {
    try {
        const stored = Number(localStorage.getItem(EXECUTOR_PANEL_WIDTH_KEY));
        if (
            Number.isFinite(stored) &&
            stored >= EXECUTOR_PANEL_MIN_WIDTH &&
            stored <= EXECUTOR_PANEL_MAX_WIDTH
        ) {
            return stored;
        }
    } catch {
        // localStorage may be unavailable; the default width still works.
    }
    return EXECUTOR_PANEL_DEFAULT_WIDTH;
}

export const useExecutorStore = create<ExecutorUIState>()((set) => ({
    open: false,
    selectedPort: null,
    width: initialExecutorWidth(),
    setOpen: (open) => set(() => ({ open })),
    setSelectedPort: (selectedPort) => set(() => ({ selectedPort })),
    setWidth: (width) =>
        set(() => ({
            width: Math.min(
                EXECUTOR_PANEL_MAX_WIDTH,
                Math.max(EXECUTOR_PANEL_MIN_WIDTH, width),
            ),
        })),
    show: (port) => set(() => ({ open: true, selectedPort: port })),
}));

export interface FilterState {
    filter: number;
    filterCount: number;
    setFilter: (filter: number) => void;
}

export const useFilterStore = create<FilterState>()((set) => ({
    filter: 0,
    filterCount: 10,
    setFilter: (filter) => set(() => ({ filter })),
}));

export interface GroupState {
    groups: IGroup[];
    setGroups: (groups: IGroup[]) => void;
    addGroup: (group: IGroup) => void;
    updateGroup: (group: IGroup) => void;
    removeGroup: (id: string) => void;
}

export const useGroupStore = create<GroupState>()((set) => ({
    groups: [],
    setGroups: (groups) => set(() => ({ groups })),
    addGroup: (group) => set((state) => ({ groups: [...state.groups, group] })),
    updateGroup: (newGroup) =>
        set((state) => ({
            groups: state.groups.map((group) =>
                group.id === newGroup.id ? newGroup : group,
            ),
        })),
    removeGroup: (id) =>
        set((state) => ({
            groups: state.groups.filter((group) => group.id !== id),
        })),
}));
