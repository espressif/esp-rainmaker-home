/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useCallback, useRef, useMemo, useEffect, useContext } from "react";
import type { ESPCDFGroup } from "@store";
import { useCDF } from "@shared/hooks/useCDF";
import { useHomeViewModel, type UseHomeViewModelResult } from "./useHomeViewModel";
import { useMigrationPromptViewModel } from "./useMigrationPromptViewModel";
import { useFocusEffect, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { useToast } from "@shared/hooks/useToast";
import { getDefaultHomeTabs, compareDeviceType } from "@features/group/utils/homeScreenHelpers";
import { ALL_DEVICES_TAB_ID, FILTER_ALL, HOME_ADD_DEVICE_NAV_LOCK_RESET_MS, HOME_REDIRECT_ADD_DEVICE } from "@features/group/utils/constants";
import { useAddDeviceNavigation } from "@features/provision/hooks";
import {
  PROVISION_ADD_DEVICE_SELECTION_ROUTE,
  PROVISION_SCAN_QR_ROUTE,
} from "@features/provision/constants";
import { startAllDiscovery } from "@features/group/utils/startAllDiscovery";
import { startMatterLocalDiscovery } from "@features/matter/utils/matterLocalDiscovery";
import { loadHomeNodes } from "@features/group/utils/homeNodes";
import {
  onBleDiscoveryHomeRefresh,
  startBleDiscovery,
} from "@integrations/bleDiscovery";
import type { RoomTab } from "@src/types/global";
import { getFeatures } from "@/config/features.config";
import { runtimeConfigManager } from "@config/runtime.config";
import { AppRestartContext } from "@context/appRestart.context";
import { syncSaved } from "@shared/runtimeStyle/store";
import { DEFAULT_HOME_GROUP_NAME } from "@shared/utils/constants";
import { retryHomeLoadUntilItWorks } from "@features/group/utils/retryHomeLoad";
import { isSessionLostError } from "@features/auth/utils/sessionLost";
import { onHomeSyncSucceeded } from "@shared/utils/homeSyncTracker";

export interface UseHomeScreenResult {
  isLoading: boolean;
  /** True while the last home load failed (e.g. offline); it is retried by itself. */
  homeLoadFailed: boolean;
  /** True while a push to Scan QR / add-device is in flight (Home only). */
  isNavigatingToAddDevice: boolean;
  refreshing: boolean;
  selectedRoom: RoomTab;
  setSelectedRoom: (tab: RoomTab) => void;
  roomTabs: RoomTab[];
  roomDevices: UseHomeViewModelResult["roomDevices"];
  filteredRoomDevices: UseHomeViewModelResult["roomDevices"];
  selectedDeviceTypeFilter: string;
  setSelectedDeviceTypeFilter: (filter: string) => void;
  selectedRoomGroup: ESPCDFGroup | undefined;
  controlGroups: UseHomeViewModelResult["groupControlGroups"];
  homeList: ESPCDFGroup[];
  selectedHome: ESPCDFGroup | null;
  tooltipVisible: boolean;
  tooltipPosition: { x: number; y: number };
  handleDropdownPress: (position: { x: number; y: number }) => void;
  handleCloseTooltip: () => void;
  handleHomeSelect: (home: ESPCDFGroup) => Promise<void>;
  onRefresh: () => Promise<void>;
  redirectOperations: (type: string) => void;
  showMigrationPrompt: boolean;
  handleMigrationPromptUnderstood: () => Promise<void>;
  /** True once a pull-to-refresh saves a style that differs from the one on screen. */
  styleUpdateAvailable: boolean;
  /** Whether the dialog offering to apply the saved style is open. */
  showStyleUpdateDialog: boolean;
  /** Closes the dialog and reloads the JS runtime to apply the saved style. */
  applyStyleUpdate: () => void;
  /** Closes the dialog without applying the style. */
  dismissStyleUpdateDialog: () => void;
  /**
   * Bumps on every BLE found, lost, or param read so the home device list
   * re-renders cards immediately.
   */
  bleDiscoveryRefresh: number;
}

/**
 * Manages home screen state and related actions.
 */
export function useHomeScreen(): UseHomeScreenResult {
  const { t } = useTranslation();
  const { store, isInitialized: isStoreInitialized, syncHomeWithNodes } = useCDF();
  const { groupStore: unifiedGroupStore, userStore: unifiedUserStore } = store;
  const unifiedUser = unifiedUserStore?.user;
  const toast = useToast();
  const router = useRouter();
  const { restartApp } = useContext(AppRestartContext);
  const goToAddDevice = useAddDeviceNavigation();
  const defaultTabs = useMemo(() => getDefaultHomeTabs(t), [t]);
  const hasInitialized = useRef(false);
  const initializeHomeRef = useRef<(() => Promise<void>) | null>(null);
  const isNavigatingToAddDeviceRef = useRef(false);
  const addDeviceNavResetTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const addDeviceNavFrameRef = useRef<number | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [homeLoadFailed, setHomeLoadFailed] = useState(false);
  // The store's sync function changes every render; the retry reads the latest.
  const syncHomeWithNodesRef = useRef(syncHomeWithNodes);
  syncHomeWithNodesRef.current = syncHomeWithNodes;
  const [isNavigatingToAddDevice, setIsNavigatingToAddDevice] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [styleUpdateAvailable, setStyleUpdateAvailable] = useState(false);
  const [showStyleUpdateDialog, setShowStyleUpdateDialog] = useState(false);
  const [selectedRoom, setSelectedRoom] = useState<RoomTab>(
    defaultTabs[0] ?? { label: "", id: ALL_DEVICES_TAB_ID }
  );
  const [tooltipVisible, setTooltipVisible] = useState(false);
  const [bleDiscoveryRefresh, setBleDiscoveryRefresh] = useState(0);
  const [tooltipPosition, setTooltipPosition] = useState({ x: 0, y: 0 });

  const homeList = unifiedGroupStore.groupsList;
  const selectedHome = store.getCurrentHome() ?? null;
  const activeHomeNodes = store.getNodesForCurrentHome();

  const { roomTabs, roomDevices, rooms, groupControlGroups: raw, activeRoom } =
    useHomeViewModel({
      selectedHome,
      selectedRoom,
      activeHomeNodes,
      defaultTabs,
    });

  const controlGroups = getFeatures().controlGroups ? raw : [];

  const [selectedDeviceTypeFilter, setSelectedDeviceTypeFilter] =
    useState(FILTER_ALL);

  useEffect(() => {
    setSelectedDeviceTypeFilter(FILTER_ALL);
  }, [activeRoom.id]);

  const selectedRoomGroup = useMemo(
    () =>
      activeRoom.id !== ALL_DEVICES_TAB_ID
        ? rooms.find((r) => r.id === activeRoom.id)
        : undefined,
    [activeRoom.id, rooms]
  );

  useEffect(
    () =>
      onBleDiscoveryHomeRefresh(() => {
        setBleDiscoveryRefresh((revision) => revision + 1);
      }),
    [],
  );

  const filteredRoomDevices = useMemo(() => {
    if (selectedDeviceTypeFilter === FILTER_ALL) return roomDevices;
    return roomDevices.filter((d) =>
      compareDeviceType(d.type, selectedDeviceTypeFilter)
    );
  }, [roomDevices, selectedDeviceTypeFilter]);

  const { showMigrationPrompt, handleMigrationPromptUnderstood } =
    useMigrationPromptViewModel({ store, unifiedUser });

  const initializeHome = useCallback(async () => {
    if (hasInitialized.current) return;
    try {
      // Keep the loading skeleton until CDF is ready; a follow-up effect
      // re-invokes this when `isStoreInitialized` flips true.
      if (!isStoreInitialized || !unifiedGroupStore) {
        return;
      }
      hasInitialized.current = true;

      // Do not await sync here — that locked Home until every home's nodes
      // finished. Kick sync in the background; RM/Matter adaptors await the
      // *selected* home's nodes before the shared promise settles, so clearing
      // `isLoading` in `.finally` means the empty-state gate is authoritative.
      // Only skip the skeleton when devices are already in CDF — a selected
      // home with zero nodes yet must not flash the "no device" CTA.
      const alreadyHasDevices = store.getNodesForCurrentHome().length > 0;
      if (alreadyHasDevices) {
        setIsLoading(false);
      }

      startAllDiscovery(store);
      void syncHomeWithNodes()
        .catch((error: unknown) => {
          console.error("Failed to initialize home:", error);
          if (isSessionLostError(error)) {
            // No token to retry with: the session-ended listener takes the user to login.
            unifiedUser?.sessionEnded("unauthorized");
            return;
          }
          setHomeLoadFailed(true);
          toast.showError(
            t("group.errors.failedToInitializeHome"),
            t("layout.shared.manualRefreshHelperText")
          );
        })
        .finally(() => {
          setIsLoading(false);
        });
    } catch (error) {
      console.error("Failed to initialize home:", error);
      hasInitialized.current = false;
      setIsLoading(false);
      toast.showError(
        t("group.errors.failedToInitializeHome"),
        t("layout.shared.manualRefreshHelperText")
      );
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional hook deps
  }, [isStoreInitialized, unifiedGroupStore, syncHomeWithNodes, toast, t, store]);

  initializeHomeRef.current = initializeHome;

  /**
   * If `currentHomeId` points at a deleted home (or selection is empty while
   * homes still exist), reselect — or create the default home instantly when
   * the list is empty — so the banner dropdown is not stuck loading.
   * Runs on focus after the one-shot init — delete/leave does not remount Home.
   */
  const recoverStaleHomeSelection = useCallback(async () => {
    if (!isStoreInitialized || !unifiedGroupStore) return;
    if (store.getCurrentHome()) return;

    const homes = unifiedGroupStore.groupsList ?? [];
    const hasStaleCurrentId = Boolean(unifiedGroupStore.currentHomeId);
    if (!hasStaleCurrentId && homes.length === 0) return;

    try {
      if (homes.length > 0) {
        await unifiedUser?.setCurrentHome?.(homes[0]);
        await loadHomeNodes(homes[0], store);
        return;
      }

      unifiedGroupStore.currentHomeId = null;
      const newHome = await unifiedUser?.createHome?.({
        name: DEFAULT_HOME_GROUP_NAME,
      });
      if (newHome) {
        await unifiedUser?.setCurrentHome?.(newHome);
        return;
      }

      await syncHomeWithNodes();
    } catch (error: unknown) {
      console.error("Failed to recover stale home selection:", error);
    }
  }, [
    isStoreInitialized,
    unifiedGroupStore,
    store,
    unifiedUser,
    syncHomeWithNodes,
  ]);

  useFocusEffect(
    useCallback(() => {
      const alreadyInitialized = hasInitialized.current;
      initializeHomeRef.current?.();
      // Only recover on subsequent focuses (e.g. after delete). First focus
      // relies on initializeHome's sync to establish selection.
      if (alreadyInitialized) {
        startBleDiscovery(store);
        void recoverStaleHomeSelection();
      }
    }, [recoverStaleHomeSelection, store])
  );

  // Retry init when the store becomes ready while Home is already focused.
  useEffect(() => {
    if (isStoreInitialized && !hasInitialized.current) {
      void initializeHomeRef.current?.();
    }
  }, [isStoreInitialized]);

  // Any home sync that works clears the failed state, whoever started it
  // (first load, pull-to-refresh, home switch, another screen, the retry).
  useEffect(() => onHomeSyncSucceeded(() => setHomeLoadFailed(false)), []);

  // A failed home load is retried by itself: at once when the internet comes
  // back, otherwise after growing waits. Stops when it works or Home closes.
  useEffect(() => {
    if (!homeLoadFailed) return;
    return retryHomeLoadUntilItWorks(
      () => syncHomeWithNodesRef.current({ force: true }),
      () => setHomeLoadFailed(false),
    );
  }, [homeLoadFailed]);

  // Matter discovery started while the home could not load had no home to
  // look in (e.g. app started offline), so start it again once it loads.
  // Node discovery needs no home and adds a listener per start, so not here.
  const homeLoadHadFailed = useRef(false);
  useEffect(() => {
    if (homeLoadFailed) {
      homeLoadHadFailed.current = true;
      return;
    }
    if (homeLoadHadFailed.current) {
      homeLoadHadFailed.current = false;
      startMatterLocalDiscovery(store);
    }
  }, [homeLoadFailed, store]);

  /**
   * Handles pull-to-refresh: resyncs home nodes, restarts local discovery and
   * syncs the saved style. Opens the style update dialog when the style changed.
   */
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const syncPromise = syncHomeWithNodes({ force: true });
      startAllDiscovery(store);

      const brandUrl = runtimeConfigManager.config?.brandUrl;
      const stylePromise = brandUrl
        ? syncSaved(brandUrl).catch((error: unknown) => {
            console.warn("[Home] Style sync on refresh failed:", error);
            return false;
          })
        : Promise.resolve(false);

      const [, styleChanged] = await Promise.all([syncPromise, stylePromise]);
      if (styleChanged) {
        setStyleUpdateAvailable(true);
        setShowStyleUpdateDialog(true);
      }
    } catch (error) {
      console.error("Error refreshing home:", error);
      setHomeLoadFailed(true);
    } finally {
      setRefreshing(false);
    }
  }, [syncHomeWithNodes, store]);

  /** Closes the dialog and reloads the JS runtime to apply the saved style. */
  const applyStyleUpdate = useCallback(() => {
    setShowStyleUpdateDialog(false);
    restartApp();
  }, [restartApp]);

  /** Closes the dialog; `styleUpdateAvailable` stays true. */
  const dismissStyleUpdateDialog = useCallback(() => {
    setShowStyleUpdateDialog(false);
  }, []);

  const handleHomeSelect = useCallback(
    async (home: ESPCDFGroup) => {
      if (home?.id) {
        await unifiedUser?.setCurrentHome?.(home);
        // One node_details call for this home; cached nodes show at once.
        await loadHomeNodes(home, store);
        startAllDiscovery(store);
        setTooltipVisible(false);
      }
    },
    [unifiedUser, store]
  );

  const handleDropdownPress = useCallback(
    (position: { x: number; y: number }) => {
      setTooltipPosition(position);
      setTooltipVisible((v) => !v);
    },
    []
  );

  const handleCloseTooltip = useCallback(() => setTooltipVisible(false), []);

  /**
   * Clears the Home add-device tap lock when focus returns or a push stalls.
   */
  const clearAddDeviceNavigating = useCallback(() => {
    if (addDeviceNavResetTimeoutRef.current) {
      clearTimeout(addDeviceNavResetTimeoutRef.current);
      addDeviceNavResetTimeoutRef.current = null;
    }
    if (addDeviceNavFrameRef.current != null) {
      cancelAnimationFrame(addDeviceNavFrameRef.current);
      addDeviceNavFrameRef.current = null;
    }
    isNavigatingToAddDeviceRef.current = false;
    setIsNavigatingToAddDevice(false);
  }, []);

  /**
   * Home-only add-device entry: show the header spinner first, then push Scan QR
   * on the next frames so the loader is visible before the heavy screen loads.
   * @param type - Redirect operation key (`HOME_REDIRECT_ADD_DEVICE`, …)
   */
  const redirectOperations = useCallback(
    (type: string) => {
      if (type !== HOME_REDIRECT_ADD_DEVICE) return;
      if (isNavigatingToAddDeviceRef.current) return;

      isNavigatingToAddDeviceRef.current = true;
      setIsNavigatingToAddDevice(true);

      // Same-tick `router.push` blocks JS before React can paint the spinner.
      addDeviceNavFrameRef.current = requestAnimationFrame(() => {
        addDeviceNavFrameRef.current = requestAnimationFrame(() => {
          addDeviceNavFrameRef.current = null;
          if (!isNavigatingToAddDeviceRef.current) return;
          goToAddDevice();
        });
      });

      addDeviceNavResetTimeoutRef.current = setTimeout(() => {
        clearAddDeviceNavigating();
      }, HOME_ADD_DEVICE_NAV_LOCK_RESET_MS);
    },
    [goToAddDevice, clearAddDeviceNavigating]
  );

  useFocusEffect(
    useCallback(() => {
      setTooltipVisible(false);
      clearAddDeviceNavigating();
      // Warm add-device routes so the first + tap does less JS work mid-transition.
      router.prefetch(PROVISION_SCAN_QR_ROUTE);
      router.prefetch(PROVISION_ADD_DEVICE_SELECTION_ROUTE);
      return () => {
        if (addDeviceNavResetTimeoutRef.current) {
          clearTimeout(addDeviceNavResetTimeoutRef.current);
          addDeviceNavResetTimeoutRef.current = null;
        }
      };
    }, [clearAddDeviceNavigating, router])
  );

  return {
    isLoading,
    homeLoadFailed,
    isNavigatingToAddDevice,
    refreshing,
    selectedRoom: activeRoom,
    setSelectedRoom,
    roomTabs,
    roomDevices,
    filteredRoomDevices,
    selectedDeviceTypeFilter,
    setSelectedDeviceTypeFilter,
    selectedRoomGroup,
    controlGroups,
    homeList,
    selectedHome,
    tooltipVisible,
    tooltipPosition,
    handleDropdownPress,
    handleCloseTooltip,
    handleHomeSelect,
    onRefresh,
    redirectOperations,
    showMigrationPrompt,
    handleMigrationPromptUnderstood,
    styleUpdateAvailable,
    showStyleUpdateDialog,
    applyStyleUpdate,
    dismissStyleUpdateDialog,
    bleDiscoveryRefresh,
  };
}
