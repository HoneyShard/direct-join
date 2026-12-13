import { motion } from "motion/react";
import { useFilterStore, useStore, useViewStore } from "../../store";
import type { IProfile } from "../../types/profile";
import { scaledPx } from "../../utils/scale";
import GroupList from "../Groups";
import InformationIcon from "../icons/InformationIcon";
import Text from "../Shared/Text";
import Account from "./Account";
import AccountManager from "./AccountManager";
import LaunchBar from "./LaunchBar";

interface Props {
    children?: React.ReactNode;
}

export default function AccountList(_props: Props) {
    const store = useStore();
    const filter = useFilterStore();
    const compact = useViewStore((state) => state.mode === "compact");

    const style: React.CSSProperties = {
        display: "flex",
        flexDirection: "column",
        flex: 1,
        minWidth: 0,
        gap: 8,
    };

    const tutorialStyle: React.CSSProperties = {
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        padding: 48,
    };

    const containerStyle: React.CSSProperties = {
        display: "flex",
        flexDirection: "column",
        overflowY: "scroll",
        flex: 1,
        minHeight: 0,
        paddingBottom: compact ? scaledPx(110) : 0,
        boxSizing: "border-box",
    };

    const listWrapperStyle: React.CSSProperties = {
        position: "relative",
        display: "flex",
        flexDirection: "column",
        flex: 1,
        minHeight: 0,
    };

    const filters: ((a: IProfile, b: IProfile) => number)[] = [
        (a, b) => parseInt(b.id, 36) - parseInt(a.id, 36), // Recently Added
        (a, b) => parseInt(a.id, 36) - parseInt(b.id, 36), // Least Recently Added
        (a, b) => b.lastPlayedAt - a.lastPlayedAt, // Recently Played
        (a, b) => a.lastPlayedAt - b.lastPlayedAt, // Least Recently Played
        (a, b) => a.displayName.localeCompare(b.displayName), // A to Z (Display Name)
        (a, b) => b.displayName.localeCompare(a.displayName), // Z to A (Display Name)
        (a, b) => a.username.localeCompare(b.username), // A to Z (Username)
        (a, b) => b.username.localeCompare(a.username), // Z to A (Username)
        (a, b) =>
            (a.name ?? `Profile: ${a.id}`).localeCompare(
                b.name ?? `Profile: ${b.id}`,
            ), // A to Z (Profile Name)
        (a, b) =>
            (b.name ?? `Profile: ${b.id}`).localeCompare(
                a.name ?? `Profile: ${a.id}`,
            ), // Z to A (Profile Name)
    ];

    const sortedProfiles = store.profiles.sort(filters[filter.filter]);
    const selectedProfile =
        store.selectedIndex !== null
            ? (sortedProfiles[store.selectedIndex] ?? null)
            : null;
    const selectedState = selectedProfile
        ? (store.states.find(
              (state) => state.profileId === selectedProfile.id,
          ) ?? null)
        : null;

    return (
        <div style={style}>
            <AccountManager />
            <GroupList />
            {store.profiles.length === 0 ? (
                <div style={tutorialStyle}>
                    <InformationIcon />
                    <Text variant="title">
                        Welcome to Raptor Manager, new user!
                    </Text>
                    <Text>
                        Start by adding your account by clicking the + button in
                        top left.
                    </Text>
                </div>
            ) : (
                <div style={listWrapperStyle}>
                    <div style={containerStyle}>
                        {sortedProfiles.map((profile, i) => (
                            <motion.div
                                key={profile.id}
                                initial={{ opacity: 0, y: 10 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ delay: i * 0.05 }}
                                style={{ width: "100%", minHeight: 64 }}
                            >
                                <Account
                                    key={JSON.stringify(profile)}
                                    active={store.selectedIndex === i}
                                    profile={profile}
                                    state={
                                        store.states.find(
                                            (state) =>
                                                state.profileId === profile.id,
                                        ) ?? {
                                            profileId: profile.id,
                                            connected: false,
                                            pid: null,
                                            client: null,
                                            port: null,
                                        }
                                    }
                                    onClick={() =>
                                        store.setSelectedIndex(
                                            store.selectedIndex === i
                                                ? null
                                                : i,
                                        )
                                    }
                                />
                            </motion.div>
                        ))}
                    </div>
                    {compact && (
                        <LaunchBar
                            profile={selectedProfile}
                            state={selectedState}
                        />
                    )}
                </div>
            )}
        </div>
    );
}
