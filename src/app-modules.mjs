// The current application bundle moved to a new chunk queue.
export function appRequire(label) {
  const chunk = [window['chunk_@flow-web/desktop'], window['@flow-web/desktop:stable']]
    .find(value => typeof value?.push === 'function' && value.push !== Array.prototype.push);
  if (!chunk) throw new Error('Doubao desktop module loader is unavailable');
  // The runtime will only invoke the callback for a new chunk ID.
  return new Promise(resolve => chunk.push([[label + '_' + crypto.randomUUID()], {}, resolve]));
}

// These modules have moved between desktop builds. Resolve by the observed
// source/export contract before requiring; requiring a missing id poisons cache.
export function appModule(req, kind) {
  // Match the webpack export declaration, not an unrelated nested property.
  const exportsKey = (source, key) => new RegExp('\\.d\\(\\w+,(?:\\{\\},)?\\{[^}]*\\b' + key + ':').test(source);
  const definitions = {
    stores: { ids: [110872, 521109], match: s => s.includes('chat-ioc-manager: store')
      && (s.includes('Wp:') || s.includes('QY:') && s.includes('getAsyncStore instead')) },
    runtimeSelection: { ids: [438244], match: s => (s.includes('getInputToolConversationRuntimeEnvironment:') && s.includes('getInputToolConversationStateSnapshot:'))
      || (s.includes('subscribeInputToolConversationRuntimeEnvironment:') && s.includes('conversationStateByScopeId')
        && /\bZE:\w+=>/u.test(s) && s.includes('field:"selectedDevice"')) },
    attachments: { ids: [284642, 109595], match: s => s.includes('attachmentStatesSelector:')
      && s.includes('attachmentsMap') && s.includes('attachmentsStore')
      && (/getAttachmentActions:\(\)=>[\w$]+(?:,|\})/u.test(s)
        || s.includes('attachmentKeysOrLocalKeysSelector:') && s.includes('deleteAttachment:')) },
    attachmentBlock: { ids: [907216, 613922], match: s => (exportsKey(s, 'S') || exportsKey(s, 'q'))
      && s.includes('transform:') && s.includes('BLOCK_ATTACHMENT') && s.includes('attachmentStates:') },
    skills: { ids: [359531, 609347], match: s => exportsKey(s, 'skillsFacadeApiService') || exportsKey(s, 'Sf') && exportsKey(s, 'SI') },
    tasks: { ids: [], match: s => s.includes('initApiService') && s.includes('"flowAgentGeneral"') },
    sandbox: { ids: [987391, 876207], match: s => (s.includes('H:') || exportsKey(s, 'o'))
      && s.includes('resolvedSharedFolders:') && s.includes('projectFolders:') && s.length < 1500 },
    projects: { ids: [], match: s => (s.includes('th:') || exportsKey(s, 'Vc'))
      && s.includes('async createProject(') && s.includes('async deleteProject(') },
    // Older builds had duplicate project device helpers. The known factory IDs
    // still need the matching source before the module can be loaded.
    projectDevice: { ids: [193447, 670245, 82197, 554995, 310092], match: s => s.includes('project_shared_get_device_error')
      && s.includes('getDeviceInfo()') && s.length < 1500
      && (exportsKey(s, 'U') || exportsKey(s, 'N') && s.includes('project_get_device_info')) },
  };
  if (kind === 'communication') {
    if (!req.m) return req(763283);
    const source = Object.values(req.m).map(f => f.toString()).find(s => s.includes('cua.local_file.sandbox_instance.update_conversation') && s.length < 1500);
    const id = source?.match(/var \w+=\w+\((?:"([^"]+)"|(\d+))\)/u);
    if (!id) throw new Error('Doubao sandbox communication module is unavailable');
    const module = req(id[1] ?? Number(id[2]));
    return { _: module._ ?? module.O };
  }
  const def = definitions[kind];
  if (!def) throw new Error('Unknown Doubao module: ' + kind);
  if (!req.m) {
    if (def.ids.length) return req(def.ids[0]);
    throw new Error('Doubao ' + kind + ' module discovery is unavailable');
  }
  const load = id => {
    const module = req(id);
    if (kind === 'skills' && module.skillsFacadeApiService) {
      return { Sf: module.skillsFacadeApiService, iv: module.flowAgentGeneralApiService };
    }
    if (kind === 'tasks') return Object.values(module).find(service => typeof service?.AGWTaskTerminate === 'function');
    if (kind === 'attachments' && module.DL && !module.getAttachmentActions) {
      return { getAttachmentActions: module.DL, getAttachmentStates: module.uO, getAttachmentsKeys: module._5 };
    }
    const aliases = { stores: ['Wp', 'QY'], runtimeSelection: ['getInputToolConversationRuntimeEnvironment', 'ZE'],
      attachmentBlock: ['S', 'q'], sandbox: ['H', 'o'], projects: ['th', 'Vc'], projectDevice: ['U', 'N'] };
    const [name, alias] = aliases[kind] ?? [];
    return name && !module[name] ? { ...module, [name]: module[alias] } : module;
  };
  for (const id of def.ids) if (req.m[id] && def.match(req.m[id].toString())) return load(id);
  const matches = Object.entries(req.m).filter(([, f]) => def.match(f.toString()));
  if (matches.length !== 1) throw new Error('Doubao ' + kind + ' module is unavailable or ambiguous; update the CLI');
  const [id] = matches[0];
  return load(/^\d+$/u.test(id) ? Number(id) : id);
}

export const APP_REQUIRE_BOOTSTRAP = `const appRequire = ${appRequire.toString()};`;
export const APP_MODULE_BOOTSTRAP = `${APP_REQUIRE_BOOTSTRAP}\nconst appModule = ${appModule.toString()};`;
