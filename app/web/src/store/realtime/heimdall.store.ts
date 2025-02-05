import { defineStore } from "pinia";
import * as Comlink from "comlink";
import { watch, computed, reactive, Reactive } from "vue";
import { useQueryClient } from "@tanstack/vue-query";
import { DBInterface, Id, BustCacheFn } from "@/workers/types/dbinterface";
import { ChangeSetId } from "@/api/sdf/dal/change_set";
import { useAuthStore } from "../auth.store";
import { useChangeSetsStore } from "../change_sets.store";
import { useWorkspacesStore } from "../workspaces.store";

export const useHeimdall = defineStore("heimdall", () => {
  const authStore = useAuthStore();

  if (!authStore.selectedOrDefaultAuthToken)
    throw new Error("Missing Auth Token");

  const queryClient = useQueryClient();
  const bustTanStackCache: BustCacheFn = (
    workspaceId: string,
    changeSetId: string,
    kind: string,
    id: string,
  ) => {
    const queryKey = [workspaceId, changeSetId, kind, id];
    // eslint-disable-next-line no-console
    console.log("💥 bust cache for", queryKey);
    queryClient.invalidateQueries({ queryKey });
  };

  const workerUrl =
    import.meta.env.VITE_SI_ENV === "local"
      ? "../../workers/webworker.ts"
      : "webworker.js";
  const worker = new Worker(new URL(workerUrl, import.meta.url), {
    type: "module",
  });
  const db: Comlink.Remote<DBInterface> = Comlink.wrap(worker);

  // PSA: these are not await'd
  // but stuff happens in here we do need to wait for
  // figure that out :sweat:
  db.addListenerBustCache(Comlink.proxy(bustTanStackCache));
  db.setBearer(authStore.selectedOrDefaultAuthToken);

  db.initBifrost();

  const connectionShouldBeEnabled = computed(
    () =>
      authStore.userIsLoggedInAndInitialized &&
      authStore.selectedWorkspaceToken,
  );

  watch(
    connectionShouldBeEnabled,
    () => {
      if (connectionShouldBeEnabled.value) {
        db.bifrostReconnect();
      } else {
        db.bifrostClose();
      }
    },
    { immediate: true },
  );

  /**
   * PSA, comlink isn't able to serialize a symbol over the wire...
   * So we're using -1 as a replacement for NOROW on this side of the fence...
   */

  const bifrost = async <T>(args: {
    workspaceId: string;
    changeSetId: ChangeSetId;
    kind: string;
    id: Id;
  }): Promise<Reactive<T> | null> => {
    // eslint-disable-next-line no-console
    console.log("🌈 bifrost query", args.kind, args.id);
    const maybeAtomDoc = await db.get(args.changeSetId, args.kind, args.id);
    if (maybeAtomDoc === -1) {
      db.mjolnir(args.workspaceId, args.changeSetId, args.kind, args.id);
      return null;
    }
    return reactive(maybeAtomDoc);
  };

  // cold start
  const niflheim = async (
    workspaceId: string,
    changeSetId: ChangeSetId,
    force?: boolean,
  ) => {
    // eslint-disable-next-line no-console
    console.log("❄️ NIFLHEIM ❄️");
    let coldstart = true;
    if (!force) {
      coldstart = !(await db.changeSetExists(workspaceId, changeSetId));
    }
    if (coldstart) await db.niflheim(workspaceId, changeSetId);
  };

  const changeSetId = computed(() => {
    const changeSetsStore = useChangeSetsStore();
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    return changeSetsStore.selectedChangeSetId!;
  });
  const workspaceId = computed(() => {
    const workspaceStore = useWorkspacesStore();
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    return workspaceStore.selectedWorkspacePk!;
  });

  const makeKey = (kind: string, id?: string) => {
    return [
      workspaceId.value,
      changeSetId.value,
      kind,
      id ?? changeSetId.value,
    ];
  };

  const prune = async (workspaceId: string, changeSetId: string) => {
    await db.pruneAtomsForClosedChangeSet(workspaceId, changeSetId);
  };

  const makeArgs = (kind: string, id?: string) => {
    return {
      workspaceId: workspaceId.value,
      changeSetId: changeSetId.value,
      kind,
      id: id ?? changeSetId.value,
    };
  };

  /*
  const fullDiagnosticTest = async () => {
    await db.fullDiagnosticTest();
  }; */

  const odin = async () => {
    const allData = await db.odin();
    // eslint-disable-next-line no-console
    console.log("⚡ ODIN ⚡");
    // eslint-disable-next-line no-console
    console.log(allData);
  };

  return {
    changeSetId,
    workspaceId,
    makeKey,
    makeArgs,
    odin,
    niflheim,
    bifrost,
    prune,
    // fullDiagnosticTest,
    connectionShouldBeEnabled,
  };
});
