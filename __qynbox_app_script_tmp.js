
class Component extends DCLogic {

  state = {
    tab: 'mail',
    selectedId: null,
    selectedIds: [],
    selectedMessageCache: null,
    linkedCalendarEvents: [],
    calendarAlertedIds: {},
    composeDraftId: null,
    composeDraftDirty: false,
    composeDraftSaving: false,
    composeDraftStatus: '',
    composeX: null,
    composeY: null,
    listening: false,
    cmd: '',
    searchQuery: '',
    cmdBusy: false,
    acctMenu: false,
    connectOpen: false,
    connectStep: 'form',
    cEmail: '',
    cPwd: '',
    cErr: '',
    cShow: false,
    accounts: [],
    activeAccountId: null,
    emailApiBase: 'http://127.0.0.1:8765',
    composeOpen: false,
    composeSending: false,
    cTo: '',
    cSubject: '',
    cBody: '',
    composeCalendarDate: '',
    composeCalendarTime: '',
    composeCalendarEndDate: '',
    composeCalendarEndTime: '',
    composeCalendarLocation: '',
    composeCalendarAttendees: '',
    composeCalendarReminder: '15',
    taskItems: [],
    taskPriority: 'Medium',
    taskDueDate: '',
    taskDueTime: '',
    taskStatus: 'Pending',
    taskReminder: '30',
    taskSourceMessageId: '',
    taskEditId: null,
    notificationItems: [],
    seenInboxMessageIds: [],
    customLabels: [],
    labelSearchQuery: '',
    activeLabelFilter: '',
    toast: null,
    bellOpen: false,
    moreOpen: false,
    settingsFullName: '',
    settingsProfileImage: '',
    settingsPassword: '',
    settingsTimezone: '',
    settingsTheme: 'system',
    settingsNotifications: 'all',
    settingsSaving: false,
    manualCalendarOpen: false,
    manualCalendarSourceId: null,
    manualCalendarTitle: '',
    manualCalendarDate: '',
    manualCalendarTime: '',
    manualCalendarErr: '',
    calendarEventDetailId: null,
    calendarEventEditorOpen: false,
    calendarEventEditId: null,
    calendarEventEditTitle: '',
    calendarEventEditDate: '',
    calendarEventEditTime: '',
    calendarEventEditNotes: '',
    calendarEventEditErr: '',
    calendarSourceMessages: {},
    loadingAccounts: false,
    loadingMessages: false,
    activeFolder: 'inbox',
    emails: [],
    folderCounts: {},
    replyText: '',
    calView: 'week',
    calendarFocusDate: '',
    taskDone: {},
    taskFilter: 'all'
  };

  folderAlias = {
    inbox: 'inbox',
    important: 'important',
    snoozed: 'snoozed',
    sent: 'sent',
    archive: 'archive',
    drafts: 'draft',
    draft: 'draft',
    trash: 'deleted',
    deleted: 'deleted',
  };

  accountPalette = [
    'linear-gradient(135deg,#2E8BFF,#06C6A9)',
    'linear-gradient(135deg,#7C5CFF,#2E8BFF)',
    'linear-gradient(135deg,#06C6A9,#2E8BFF)',
    'linear-gradient(135deg,#FF8A4A,#FFC24B)',
    'linear-gradient(135deg,#2DB67C,#1FA2FF)',
    'linear-gradient(135deg,#FF6B57,#E26CFF)',
  ];

  syncFolders = ['inbox', 'important', 'draft', 'sent', 'archive', 'deleted', 'snoozed'];

  uiToBackendFolder(uiFolder) {
    return this.folderAlias[(uiFolder || 'inbox').toLowerCase()] || (uiFolder || 'inbox');
  }

  componentDidMount() {
    this.refreshAccounts({ preferAccountId: localStorage.getItem('qynboxActiveAccountId') || null });
    this.ensureBrowserNotificationPermission();
    try { var QB_KEY = 'qynboxUiTheme'; var qbApply = function (t) { var n = t === 'dark' ? 'dark' : 'light'; document.documentElement.setAttribute('data-qynbox-theme', n); try { localStorage.setItem(QB_KEY, n); } catch (e) {} }; qbApply(localStorage.getItem(QB_KEY) === 'dark' ? 'dark' : 'light'); if (!window.__qbThemeBound) { window.__qbThemeBound = true; document.addEventListener('click', function (e) { var sb = e.target.closest && e.target.closest('[data-qynbox-theme-set]'); if (sb) { qbApply(sb.getAttribute('data-qynbox-theme-set')); return; } var b = e.target.closest && e.target.closest('[data-qynbox-theme-toggle]'); if (!b) return; var cur = document.documentElement.getAttribute('data-qynbox-theme') === 'dark' ? 'dark' : 'light'; qbApply(cur === 'dark' ? 'light' : 'dark'); }); } } catch (e) {}
    document.addEventListener('pointerdown', this.handleGlobalPointerDown, true);
    document.addEventListener('keydown', this.handleGlobalKeyDown, true);
    this._realtime = window.setInterval(() => {
      void this.runPollingTick();
    }, 12000);
  }

  componentDidUpdate(prevProps, prevState) {
    if ((this.state.composeOpen && this.composeSupportsDrafts()) && (
      prevState.composeOpen !== this.state.composeOpen ||
      prevState.cBody !== this.state.cBody ||
      prevState.composeDraftId !== this.state.composeDraftId
    )) {
      this.syncComposeEditorFromState();
    }
  }

  componentWillUnmount() {
    clearTimeout(this._toast);
    clearInterval(this._realtime);
    clearTimeout(this._composeAutosave);
    document.removeEventListener('pointerdown', this.handleGlobalPointerDown, true);
    document.removeEventListener('keydown', this.handleGlobalKeyDown, true);
    this.stopComposeDrag();
  }

  handleGlobalPointerDown = (event) => {
    if (!this.state.bellOpen) return;
    const target = event?.target;
    if (target && typeof target.closest === 'function' && target.closest('[data-qynbox-bell-root="true"]')) return;
    this.setState({ bellOpen: false });
  }

  handleGlobalKeyDown = (event) => {
    if (!this.state.bellOpen) return;
    if (event?.key === 'Escape') {
      this.setState({ bellOpen: false });
    }
  }

  composeSupportsDrafts(tab = this.state.tab) {
    return tab === 'mail' || tab === 'voice';
  }

  composeHasMailDraftContent(state = this.state) {
    return [state.cTo, state.cSubject, state.cBody].some((value) => String(value || '').trim().length > 0);
  }

  composeMailDraftSignature(state = this.state) {
    return JSON.stringify([
      String(state.cTo || '').trim(),
      String(state.cSubject || '').trim(),
      String(state.cBody || '').trim(),
    ]);
  }

  clearComposeAutosave() {
    clearTimeout(this._composeAutosave);
    this._composeAutosave = null;
  }

  composeEditorEl() {
    return document.getElementById('qa-compose-editor');
  }

  syncComposeEditorFromState() {
    const editor = this.composeEditorEl();
    if (!editor) return;
    const nextHtml = String(this.state.cBody || '');
    if (editor.innerHTML !== nextHtml) {
      editor.innerHTML = nextHtml;
    }
  }

  cacheComposeSelection() {
    const editor = this.composeEditorEl();
    const selection = window.getSelection ? window.getSelection() : null;
    if (!editor || !selection || !selection.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (!editor.contains(range.commonAncestorContainer)) return;
    this._composeRange = range.cloneRange();
  }

  restoreComposeSelection() {
    const editor = this.composeEditorEl();
    const selection = window.getSelection ? window.getSelection() : null;
    if (!editor || !selection) return;
    editor.focus();
    if (!this._composeRange) return;
    selection.removeAllRanges();
    selection.addRange(this._composeRange);
  }

  preventComposeToolbarMouseDown(event) {
    if (event && typeof event.preventDefault === 'function') {
      event.preventDefault();
    }
  }

  applyComposeFormat(command) {
    const editor = this.composeEditorEl();
    if (!editor) return;
    this.restoreComposeSelection();
    try {
      document.execCommand('styleWithCSS', false, false);
    } catch (error) {
    }
    try {
      document.execCommand(command, false, null);
    } catch (error) {
      return;
    }
    this.cacheComposeSelection();
    this.updateComposeMailField('cBody', editor.innerHTML);
  }

  handleComposeRichBodyInput(event) {
    this.cacheComposeSelection();
    this.updateComposeMailField('cBody', event?.target?.innerHTML || '');
  }

  showComposeAttachmentInfo() {
    this.notify('Attachments are not supported yet in this build');
  }

  startComposeDrag(event) {
    if (!event || (typeof event.button === 'number' && event.button !== 0)) return;
    const modal = document.getElementById('qa-compose-modal');
    if (!modal) return;
    const target = event.target;
    if (target && typeof target.closest === 'function' && target.closest('[data-compose-no-drag="true"]')) return;
    if (typeof event.preventDefault === 'function') event.preventDefault();
    const rect = modal.getBoundingClientRect();
    const offsetX = event.clientX - rect.left;
    const offsetY = event.clientY - rect.top;
    this._composeDragMove = (moveEvent) => {
      const maxX = Math.max(12, window.innerWidth - rect.width - 12);
      const maxY = Math.max(12, window.innerHeight - rect.height - 12);
      const nextX = Math.max(12, Math.min(moveEvent.clientX - offsetX, maxX));
      const nextY = Math.max(12, Math.min(moveEvent.clientY - offsetY, maxY));
      this.setState({ composeX: nextX, composeY: nextY });
    };
    this._composeDragStop = () => {
      this.stopComposeDrag();
    };
    window.addEventListener('pointermove', this._composeDragMove, true);
    window.addEventListener('pointerup', this._composeDragStop, true);
  }

  stopComposeDrag() {
    if (this._composeDragMove) {
      window.removeEventListener('pointermove', this._composeDragMove, true);
      this._composeDragMove = null;
    }
    if (this._composeDragStop) {
      window.removeEventListener('pointerup', this._composeDragStop, true);
      this._composeDragStop = null;
    }
  }

  scheduleComposeAutosave() {
    this.clearComposeAutosave();
    if (!this.state.composeOpen || !this.composeSupportsDrafts() || !this.state.activeAccountId || !this.composeHasMailDraftContent()) return;
    this._composeAutosave = window.setTimeout(() => {
      void this.saveMailDraft({ switchToDrafts: false, notify: false, closeCompose: false, autosave: true });
    }, 2400);
  }

  updateComposeMailField(field, value) {
    this.setState((prev) => {
      const nextState = { cTo: prev.cTo, cSubject: prev.cSubject, cBody: prev.cBody, [field]: value };
      const hasDraftContent = this.composeHasMailDraftContent(nextState);
      const supportsDrafts = this.composeSupportsDrafts(prev.tab);
      return {
        [field]: value,
        composeDraftDirty: supportsDrafts ? hasDraftContent : prev.composeDraftDirty,
        composeDraftStatus: supportsDrafts ? (hasDraftContent ? 'Saving...' : '') : prev.composeDraftStatus,
      };
    }, () => {
      if (this.composeHasMailDraftContent() && this.composeSupportsDrafts()) {
        this.scheduleComposeAutosave();
      } else {
        this.clearComposeAutosave();
      }
    });
  }


  isAccountConnected(email) {
    const normalized = String(email || '').trim().toLowerCase();
    return this.state.accounts.some(
      (account) => String(account.email_address || account.email || '').trim().toLowerCase() === normalized,
    );
  }

  notify(msg) {
    this.setState({ toast: msg });
    clearTimeout(this._toast);
    this._toast = setTimeout(() => this.setState({ toast: null }), 2400);
  }

  getEmailBase() {
    return (this.state.emailApiBase || 'http://127.0.0.1:8765').trim();
  }

  getGoogleApiBase() {
    try {
      if (window.location && /^https?:/i.test(String(window.location.origin || ''))) {
        return String(window.location.origin);
      }
    } catch (error) {
    }
    return 'http://127.0.0.1:3000';
  }

  browserTimezone() {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch (error) {
      return 'UTC';
    }
  }

  settingsStateFromAccount(account) {
    return {
      settingsFullName: account ? String(account.name || '').trim() : '',
      settingsProfileImage: account ? String(account.profileImage || '').trim() : '',
      settingsPassword: '',
      settingsTimezone: account ? String(account.timezoneName || '').trim() || this.browserTimezone() : this.browserTimezone(),
      settingsTheme: account ? String(account.themePref || 'system').trim() || 'system' : 'system',
      settingsNotifications: account ? String(account.notificationPref || 'all').trim() || 'all' : 'all',
    };
  }

  readConnections() {
    try {
      const raw = localStorage.getItem('qynboxConnections') || '[]';
      const data = JSON.parse(raw);
      return Array.isArray(data) ? data : [];
    } catch (error) {
      return [];
    }
  }

  saveConnections(items) {
    localStorage.setItem('qynboxConnections', JSON.stringify(items || []));
  }

  workspaceKey(kind, accountId = this.state.activeAccountId) {
    return `qynbox:${kind}:${String(accountId || 'guest')}`;
  }

  readWorkspace(kind, fallback, accountId = this.state.activeAccountId) {
    try {
      const raw = localStorage.getItem(this.workspaceKey(kind, accountId));
      if (!raw) return fallback;
      const value = JSON.parse(raw);
      return value === undefined || value === null ? fallback : value;
    } catch (error) {
      return fallback;
    }
  }

  writeWorkspace(kind, value, accountId = this.state.activeAccountId) {
    localStorage.setItem(this.workspaceKey(kind, accountId), JSON.stringify(value));
  }

  normalizeTaskItem(task) {
    return {
      id: String(task?.id || `task-${Date.now()}`),
      title: String(task?.title || '').trim(),
      description: String(task?.description || '').trim(),
      priority: String(task?.priority || 'Medium').trim() || 'Medium',
      dueDate: this.normalizeCalendarDate(task?.dueDate || ''),
      dueTime: this.normalizeCalendarTime(task?.dueTime || '') || '',
      status: String(task?.status || 'Pending').trim() || 'Pending',
      reminder: String(task?.reminder || '30').trim() || '30',
      sourceMessageId: String(task?.sourceMessageId || '').trim(),
      createdAt: String(task?.createdAt || new Date().toISOString()),
    };
  }

  manualCalendarEvents(events = []) {
    return (events || []).filter((event) => event && !event.auto).map((event) => ({
      ...event,
      date: this.normalizeCalendarDate(event.date) || this.isoCalendarDate(new Date()),
      time: event.time || 'All day',
      endDate: this.normalizeCalendarDate(event.endDate || event.date || '') || '',
      endTime: this.normalizeCalendarTime(event.endTime || '') || '',
      location: String(event.location || '').trim(),
      attendees: Array.isArray(event.attendees) ? event.attendees : String(event.attendees || '').split(',').map((item) => item.trim()).filter(Boolean),
      reminderMinutes: String(event.reminderMinutes || '15').trim() || '15',
      startsAtMs: this.calendarStartsAt(event.date, event.time),
      auto: false,
    }));
  }

  loadWorkspaceState(accountId = this.state.activeAccountId) {
    if (!accountId) return;
    const taskItems = this.readWorkspace('tasks', [], accountId).map((task) => this.normalizeTaskItem(task)).filter((task) => task.title);
    const customLabels = this.normalizeCustomLabels(this.readWorkspace('labels', [], accountId));
    const notificationItems = this.readWorkspace('notifications', [], accountId).map((item) => ({
      id: String(item?.id || `note-${Date.now()}`),
      icon: String(item?.icon || '!'),
      title: String(item?.title || '').trim(),
      time: String(item?.time || new Date().toISOString()),
      read: !!item?.read,
      kind: String(item?.kind || '').trim(),
      targetMessageId: String(item?.targetMessageId || '').trim(),
      targetFolder: String(item?.targetFolder || '').trim(),
      targetTaskId: String(item?.targetTaskId || '').trim(),
      targetEventId: String(item?.targetEventId || '').trim(),
      targetDate: String(item?.targetDate || '').trim(),
    })).filter((item) => item.title);
    const manualEvents = this.manualCalendarEvents(this.readWorkspace('calendar-events', [], accountId));
    const seenInboxMessageIds = this.readWorkspace('seen-inbox', [], accountId).map((item) => String(item || '')).filter(Boolean);
      this.setState((prev) => ({
        taskItems,
        customLabels,
        notificationItems,
        seenInboxMessageIds,
        linkedCalendarEvents: this.mergedCalendarEvents(manualEvents, prev.calendarSourceMessages || {}),
        activeLabelFilter: customLabels.some((item) => this.labelNamesEqual(item.name, prev.activeLabelFilter)) ? prev.activeLabelFilter : '',
        labelSearchQuery: '',
      }));
  }

  persistWorkspaceState(partial = {}, accountId = this.state.activeAccountId) {
    if (!accountId) return;
    if (partial.taskItems) {
      this.writeWorkspace('tasks', partial.taskItems, accountId);
    }
    if (partial.notificationItems) {
      this.writeWorkspace('notifications', partial.notificationItems, accountId);
    }
    if (partial.seenInboxMessageIds) {
      this.writeWorkspace('seen-inbox', partial.seenInboxMessageIds, accountId);
    }
    if (partial.customLabels) {
      this.writeWorkspace('labels', this.normalizeCustomLabels(partial.customLabels).map((item) => item.name), accountId);
    }
    if (partial.linkedCalendarEvents) {
      this.writeWorkspace('calendar-events', this.manualCalendarEvents(partial.linkedCalendarEvents), accountId);
    }
  }

  ensureBrowserNotificationPermission() {
    if (typeof Notification === 'undefined' || this._notificationPermissionRequested) return;
    if (Notification.permission !== 'default') return;
    this._notificationPermissionRequested = true;
    try {
      const maybePromise = Notification.requestPermission();
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {});
      }
    } catch (error) {
    }
  }

  openBrowserNotification(title, body = '') {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    try {
      new Notification(title, { body });
    } catch (error) {
    }
  }

  appendNotification(notification, accountId = this.state.activeAccountId, options = {}) {
    const id = String(notification?.id || `note-${Date.now()}`);
    if (!accountId || !notification || !notification.title) return;
    if ((this.state.notificationItems || []).some((item) => item.id === id)) return;
    if (options.alert) {
      this.notify(String(notification.title || '').trim());
      this.openBrowserNotification(String(notification.title || '').trim(), String(options.body || '').trim());
    }
    this.setState((prev) => {
      const notificationItems = [{
        id,
        icon: String(notification.icon || '!'),
        title: String(notification.title || '').trim(),
        time: String(notification.time || new Date().toISOString()),
        read: false,
        kind: String(notification.kind || '').trim(),
        targetMessageId: String(notification.targetMessageId || '').trim(),
        targetFolder: String(notification.targetFolder || '').trim(),
        targetTaskId: String(notification.targetTaskId || '').trim(),
        targetEventId: String(notification.targetEventId || '').trim(),
        targetDate: String(notification.targetDate || '').trim(),
      }, ...(prev.notificationItems || [])].slice(0, 40);
      this.persistWorkspaceState({ notificationItems }, accountId);
      return { notificationItems };
    });
  }

  markNotificationRead(notificationId, accountId = this.state.activeAccountId) {
    if (!notificationId) return;
    this.setState((prev) => {
      const notificationItems = (prev.notificationItems || []).map((item) => String(item.id) === String(notificationId) ? { ...item, read: true } : item);
      this.persistWorkspaceState({ notificationItems }, accountId);
      return { notificationItems };
    });
  }

  openNotificationTarget(notification) {
    if (!notification) return;
    const accountId = this.state.activeAccountId;
    this.markNotificationRead(notification.id, accountId);
    this.setState({ bellOpen: false, moreOpen: false });
    if (notification.kind === 'mail' && notification.targetMessageId) {
      this.setState({ tab: 'mail', activeFolder: notification.targetFolder || 'inbox', selectedId: null, selectedMessageCache: null, searchQuery: '' });
      void this.loadMailbox(accountId, notification.targetFolder || 'inbox', { selectedId: notification.targetMessageId });
      return;
    }
    if (notification.kind === 'task' && notification.targetTaskId) {
      const task = (this.state.taskItems || []).find((item) => String(item.id) === String(notification.targetTaskId)) || null;
      if (task) {
        this.openTaskComposer(null, task);
      } else {
        this.setState({ tab: 'tasks', taskFilter: 'all' });
      }
      return;
    }
    if (notification.kind === 'event' && notification.targetEventId) {
      this.setState({
        tab: 'calendar',
        calView: 'day',
        calendarFocusDate: notification.targetDate || this.calendarDateKey(new Date()),
        calendarEventDetailId: notification.targetEventId,
        calendarEventEditorOpen: false,
      });
    }
  }

  registerInboxNotifications(emails = [], accountId = this.state.activeAccountId, options = {}) {
    const currentSeen = this.state.seenInboxMessageIds || [];
    const nextSeenInboxMessageIds = Array.from(new Set([...(currentSeen || []), ...emails.map((item) => item.id)]));
    if (!options.silent) {
      this.persistWorkspaceState({ seenInboxMessageIds: nextSeenInboxMessageIds }, accountId);
      return nextSeenInboxMessageIds;
    }
    const unseen = emails.filter((item) => !currentSeen.includes(item.id));
      unseen.forEach((item) => {
        this.appendNotification({
          id: `mail-${item.id}`,
          icon: '✉',
          title: `New message from ${item.name}: ${item.subject}`,
          time: new Date().toISOString(),
          kind: 'mail',
          targetMessageId: item.id,
          targetFolder: 'inbox',
        }, accountId, {
          alert: true,
          body: item.snippet || item.subject || '',
      });
    });
    if (unseen.length) {
      this.persistWorkspaceState({ seenInboxMessageIds: nextSeenInboxMessageIds }, accountId);
    }
    return nextSeenInboxMessageIds;
  }

  taskDueTimestamp(task) {
    if (!task || !task.dueDate) return 0;
    const dueTime = task.dueTime || '11:59 PM';
    return this.calendarStartsAt(task.dueDate, dueTime);
  }

  linkedTaskForMessage(messageId) {
    if (!messageId) return null;
    return (this.state.taskItems || []).find((task) => String(task.sourceMessageId || '') === String(messageId)) || null;
  }

  openTaskComposer(sourceMessage = null, task = null) {
    const linkedTask = task ? this.normalizeTaskItem(task) : null;
    const seededMessage = sourceMessage || null;
    this.setState({
      tab: 'tasks',
      composeOpen: true,
      composeDraftId: null,
      composeSending: false,
      composeDraftDirty: false,
      composeDraftSaving: false,
      composeDraftStatus: '',
      composeX: null,
      composeY: null,
      taskEditId: linkedTask ? linkedTask.id : null,
      taskSourceMessageId: seededMessage ? String(seededMessage.id || '') : String(linkedTask?.sourceMessageId || ''),
      cTo: linkedTask ? linkedTask.title : (seededMessage ? String(seededMessage.subject || '').trim() || 'Follow up' : ''),
      cSubject: '',
      cBody: linkedTask ? linkedTask.description : (seededMessage ? String(seededMessage.bodyText || seededMessage.snippet || '').trim() : ''),
      taskPriority: linkedTask ? linkedTask.priority : 'Medium',
      taskDueDate: linkedTask ? this.formatCalendarDateDisplay(linkedTask.dueDate) : '',
      taskDueTime: linkedTask ? this.formatCalendarTypedTime(this.calendarTimeInputValue(linkedTask.dueTime)) : '',
      taskStatus: linkedTask ? linkedTask.status : 'Pending',
      taskReminder: linkedTask ? linkedTask.reminder : '30',
    });
  }

  saveTaskFromCompose() {
    const title = String(this.state.cTo || '').trim();
    if (!title) {
      this.notify('Task title is required');
      return;
    }
    const priority = String(this.state.taskPriority || 'Medium').trim();
    const validPriorities = ['Low', 'Medium', 'High', 'Urgent'];
    if (!validPriorities.includes(priority)) {
      this.notify('Priority must be valid');
      return;
    }
    const status = String(this.state.taskStatus || 'Pending').trim();
    const validStatuses = ['Pending', 'In Progress', 'Completed', 'Cancelled'];
    if (!validStatuses.includes(status)) {
      this.notify('Status must be valid');
      return;
    }
    const dueDate = this.normalizeCalendarDate(this.state.taskDueDate);
    const dueTime = this.state.taskDueTime ? this.normalizeCalendarTime(this.state.taskDueTime) : '';
    const task = this.normalizeTaskItem({
      id: this.state.taskEditId || `task-${Date.now()}`,
      title,
      description: String(this.state.cBody || '').trim(),
      priority,
      dueDate,
      dueTime,
      status,
      reminder: String(this.state.taskReminder || '30').trim() || '30',
      sourceMessageId: this.state.taskSourceMessageId,
      createdAt: new Date().toISOString(),
    });
    this.setState((prev) => {
      const taskItems = [task, ...(prev.taskItems || []).filter((item) => item.id !== task.id)];
      this.persistWorkspaceState({ taskItems }, prev.activeAccountId);
      return {
        taskItems,
        composeOpen: false,
        cTo: '',
        cSubject: '',
        cBody: '',
        taskPriority: 'Medium',
        taskDueDate: '',
        taskDueTime: '',
        taskStatus: 'Pending',
        taskReminder: '30',
        taskSourceMessageId: '',
        taskEditId: null,
      };
    });
    this.notify(this.state.taskEditId ? 'Task updated' : 'Task created');
  }

  cleanAiCommandTitle(raw, fallback) {
    let title = String(raw || '').trim();
    title = title
      .replace(/\b(today|tomorrow)\b/ig, ' ')
      .replace(/\b(on|at)\s+\d{1,2}([\/-]\d{1,2}([\/-]\d{2,4})?)?\b/ig, ' ')
      .replace(/\b(at)\s+(\d{1,2})(:\d{2})?\s*(am|pm)?\b/ig, ' ')
      .replace(/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|wed|thu|fri|sat)\b/ig, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[-:,\s]+|[-:,\s]+$/g, '')
      .trim();
    return title || fallback;
  }

  parseAiTaskCommand(prompt) {
    const text = String(prompt || '').trim();
    const match = text.match(/^(?:add|create|make)\s+(?:a\s+)?task\s*(?:called|named|for|about|to)?\s*(.*)$/i)
      || text.match(/^remind\s+me\s+(?:to\s+)?(.+)$/i);
    if (!match) return null;
    const title = this.cleanAiCommandTitle(match[1], 'New task');
    const dueDate = this.calendarDateFromText(text);
    const dueTime = this.normalizeCalendarTime(text);
    const priority = /\burgent\b/i.test(text) ? 'Urgent' : /\bhigh\b/i.test(text) ? 'High' : /\blow\b/i.test(text) ? 'Low' : 'Medium';
    return this.normalizeTaskItem({
      id: `task-ai-${Date.now()}`,
      title,
      description: '',
      priority,
      dueDate,
      dueTime: dueTime === 'All day' ? '' : dueTime,
      status: 'Pending',
      reminder: '30',
      sourceMessageId: '',
      createdAt: new Date().toISOString(),
    });
  }

  parseAiCalendarCommand(prompt) {
    const text = String(prompt || '').trim();
    const match = text.match(/^(?:add|create|make|schedule)\s+(?:a\s+)?(?:(?:calendar|calander)\s+)?(?:event|meeting|appointment)\s*(?:called|named|for|about)?\s*(.*)$/i);
    if (!match) return null;
    const date = this.calendarDateFromText(text) || this.isoCalendarDate(new Date());
    const time = this.normalizeCalendarTime(text) || 'All day';
    const title = this.cleanAiCommandTitle(match[1], 'Qynbox event');
    return {
      id: `manual-ai-${Date.now()}`,
      sourceMessageId: '',
      time,
      date,
      endDate: '',
      endTime: '',
      title,
      sub: 'Added from AI command',
      location: '',
      attendees: [],
      reminderMinutes: '15',
      color: '#2E8BFF',
      bg: 'rgba(46,139,255,.12)',
      startsAtMs: this.calendarStartsAt(date, time),
      auto: false,
    };
  }

  resolveCurrentCommandMessage() {
    const selectedId = String(this.state.selectedId || '').trim();
    if (selectedId) {
      const selectedFromList = this.state.emails.find((message) => String(message.id) === selectedId);
      if (selectedFromList) return selectedFromList;
    }
    const selectedMessage = this.state.selectedMessageCache;
    return selectedMessage && selectedMessage.providerMessageId ? selectedMessage : null;
  }

  runLocalCommand(prompt) {
    const text = String(prompt || '').trim();
    if (!text) return false;

    const commands = text.split(/(?:\s+(?:and|then)\s+|;|,\s*)/i).map((cmd) => cmd.trim()).filter(Boolean);
    const selectedMessage = this.resolveCurrentCommandMessage();
    let handled = false;

    for (const raw of commands) {
      const command = raw.trim();
      if (!command) continue;
      const lower = command.toLowerCase();

      const messageActionMatches = {
        archive: /(?:^|\W)(?:archive|move to archive|file(?: this)?)(?:\W|$)/i.test(lower),
        toTrash: /(?:^|\W)(?:move to trash|move to deleted|delete|remove from inbox|remove|trash)(?:\W|$)/i.test(lower),
        markSnoozed: /(?:^|\W)(?:snooze|snoozed)(?:\W|$)/i.test(lower),
        moveInbox: /(?:^|\W)(?:move to inbox|restore|untrash|back to inbox)(?:\W|$)/i.test(lower),
        important: /(?:^|\W)(?:mark as important|mark important|important|star|flag|pin)\b/i.test(lower),
        unimportant: /(?:^|\W)(?:unmark as important|unmark important|remove important|unstar|unflag|unpin)\b/i.test(lower),
      };
      const isUnread = /\bunread\b/i.test(lower) && !/\bmark read\b/i.test(lower);
      const isRead = /\bmark read\b|\bmark as read\b|\bmark this as read\b|\bread this\b/i.test(lower);

      const createLabelMatch = command.match(/(?:create|make|new)\s+label\s+["']?([^"']+)["']?(?:\s+(?:for|for this|on|on this|to|to this|with this)\s+(?:mail|email|message))?/i);
      const addLabelMatch = command.match(/(?:label|add label|apply label|apply tag|tag)\s+(?:this\s+|the\s+)?(?:mail|email|message)?\s*(?:as\s+)?["']?([^"']+)["']?/i);
      const removeLabelMatch = command.match(/(?:remove|delete|clear)\s+(?:label|tag)\s*(?:named)?\s*["']?([^"']+)["']?(?:\s+(?:from|off|on|of)\s+(?:this|mail|email|message))?/i);

      if (createLabelMatch) {
        const labelName = this.normalizeLabelName(createLabelMatch[1] || '');
        if (!labelName) continue;
        const mentionsMessage = /\bfor this\b|\bfor it\b|\bto this\b|\bon this\b|\bwith this\b/i.test(command);
        if (mentionsMessage && selectedMessage) {
          this.ensureCustomLabel(labelName, this.state.activeAccountId);
          void this.performLabelAction(labelName, 'add', [selectedMessage.id]);
          this.notify(`Added ${labelName} to selected message`);
        } else {
          this.ensureCustomLabel(labelName, this.state.activeAccountId);
          this.setState({ tab: 'mail', activeLabelFilter: labelName, selectedId: null, selectedMessageCache: null });
          this.notify(`${labelName} label created`);
        }
        handled = true;
        continue;
      }

      if (addLabelMatch) {
        const labelName = this.normalizeLabelName(addLabelMatch[1] || '');
        if (!labelName) continue;
        if (!selectedMessage) {
          this.notify('Select a message first');
          handled = true;
          continue;
        }
        this.ensureCustomLabel(labelName, this.state.activeAccountId);
        void this.performLabelAction(labelName, 'add', [selectedMessage.id]);
        handled = true;
        continue;
      }

      if (removeLabelMatch) {
        const labelName = this.normalizeLabelName(removeLabelMatch[1] || '');
        if (!labelName) continue;
        if (!selectedMessage) {
          this.notify('Select a message first');
          handled = true;
          continue;
        }
        void this.performLabelAction(labelName, 'remove', [selectedMessage.id]);
        handled = true;
        continue;
      }

      if (messageActionMatches.archive) {
        if (!selectedMessage) {
          this.notify('Select a message first');
          handled = true;
          continue;
        }
        void this.performMessageAction('archive', selectedMessage);
        handled = true;
        continue;
      }

      if (messageActionMatches.toTrash) {
        if (!selectedMessage) {
          this.notify('Select a message first');
          handled = true;
          continue;
        }
        void this.performMessageAction('delete', selectedMessage);
        handled = true;
        continue;
      }

      if (messageActionMatches.markSnoozed) {
        if (!selectedMessage) {
          this.notify('Select a message first');
          handled = true;
          continue;
        }
        void this.performMessageAction('snoozed', selectedMessage);
        handled = true;
        continue;
      }

      if (messageActionMatches.moveInbox) {
        if (!selectedMessage) {
          this.notify('Select a message first');
          handled = true;
          continue;
        }
        void this.performMessageAction('inbox', selectedMessage);
        handled = true;
        continue;
      }

      if (messageActionMatches.important && !messageActionMatches.unimportant && !isUnread && !isRead) {
        if (!selectedMessage) {
          this.notify('Select a message first');
          handled = true;
          continue;
        }
        if (!selectedMessage.star) {
          void this.performMessageAction('important', selectedMessage);
        } else {
          this.notify('This mail is already marked important');
        }
        handled = true;
        continue;
      }

      if (messageActionMatches.unimportant) {
        if (!selectedMessage) {
          this.notify('Select a message first');
          handled = true;
          continue;
        }
        if (selectedMessage.star) {
          void this.performMessageAction('important', selectedMessage);
        } else {
          this.notify('This mail is already not important');
        }
        handled = true;
        continue;
      }

      if (isRead) {
        if (!selectedMessage) {
          this.notify('Select a message first');
          handled = true;
          continue;
        }
        if (selectedMessage.unread) {
          void this.performMessageAction('read', selectedMessage);
        } else {
          this.notify('This mail is already marked as read');
        }
        handled = true;
        continue;
      }

      if (isUnread) {
        if (!selectedMessage) {
          this.notify('Select a message first');
          handled = true;
          continue;
        }
        if (!selectedMessage.unread) {
          void this.performMessageAction('unread', selectedMessage);
        } else {
          this.notify('This mail is already marked as unread');
        }
        handled = true;
        continue;
      }
    }

    if (handled) {
      return true;
    }

    const calendarEvent = this.parseAiCalendarCommand(text);
    if (calendarEvent) {
      this.setState((prev) => {
        const linkedCalendarEvents = [calendarEvent, ...(prev.linkedCalendarEvents || []).filter((item) => item.id !== calendarEvent.id)].slice(0, 64);
        this.persistWorkspaceState({ linkedCalendarEvents }, prev.activeAccountId);
        return {
          tab: 'calendar',
          calendarFocusDate: calendarEvent.date,
          linkedCalendarEvents,
        };
      });
      this.notify('Calendar event created');
      return true;
    }

    const task = this.parseAiTaskCommand(text);
    if (task) {
      this.setState((prev) => {
        const taskItems = [task, ...(prev.taskItems || []).filter((item) => item.id !== task.id)];
        this.persistWorkspaceState({ taskItems }, prev.activeAccountId);
        return {
          tab: 'tasks',
          taskItems,
        };
      });
      this.notify('Task created');
      return true;
    }

    return false;
  }

  updateTaskStatus(taskId, status) {
    const validStatuses = ['Pending', 'In Progress', 'Completed', 'Cancelled'];
    if (!validStatuses.includes(status)) return;
    this.setState((prev) => {
      const taskItems = (prev.taskItems || []).map((task) => task.id === taskId ? { ...task, status } : task);
      this.persistWorkspaceState({ taskItems }, prev.activeAccountId);
      return { taskItems };
    });
  }

  deleteTask(taskId) {
    if (!taskId || !window.confirm('Delete this task?')) return;
    this.setState((prev) => {
      const taskItems = (prev.taskItems || []).filter((task) => task.id !== taskId);
      this.persistWorkspaceState({ taskItems }, prev.activeAccountId);
      return { taskItems };
    });
    this.notify('Task deleted');
  }

  runPollingTick() {
    if (!this.state.activeAccountId) return Promise.resolve();
    const now = Date.now();
    (this.state.taskItems || []).forEach((task) => {
      const dueTs = this.taskDueTimestamp(task);
      if (!dueTs || task.status === 'Completed' || task.status === 'Cancelled') return;
      if (dueTs < now) {
        if (!(this.state.notificationItems || []).some((item) => item.id === `task-overdue-${task.id}`)) {
          this.appendNotification({
            id: `task-overdue-${task.id}`,
            icon: '⚑',
            title: `Task overdue: ${task.title}`,
            time: new Date().toISOString(),
            kind: 'task',
            targetTaskId: task.id,
          });
        }
        return;
      }
      const reminderMs = Number(task.reminder || '0') * 60 * 1000;
      if (reminderMs > 0 && dueTs - now <= reminderMs && dueTs - now > 0) {
        if (!(this.state.notificationItems || []).some((item) => item.id === `task-reminder-${task.id}`)) {
          this.appendNotification({
            id: `task-reminder-${task.id}`,
            icon: '✓',
            title: `Task reminder: ${task.title}`,
            time: new Date().toISOString(),
            kind: 'task',
            targetTaskId: task.id,
          });
        }
      }
    });
    (this.state.linkedCalendarEvents || []).forEach((event) => {
      if (!event || !event.id || !event.startsAtMs) return;
      const reminderMs = Number(event.reminderMinutes || '0') * 60 * 1000;
      if (reminderMs > 0 && event.startsAtMs - now <= reminderMs && event.startsAtMs - now > 0) {
        if (!(this.state.notificationItems || []).some((item) => item.id === `event-reminder-${event.id}`)) {
          this.appendNotification({
            id: `event-reminder-${event.id}`,
            icon: '⏰',
            title: `Event reminder: ${event.title}`,
            time: new Date().toISOString(),
            kind: 'event',
            targetEventId: event.id,
            targetDate: event.date,
          });
        }
      }
    });
    const activeFolder = this.state.activeFolder || 'inbox';
    if (activeFolder === 'inbox') {
      return this.loadMailbox(this.state.activeAccountId, 'inbox', { selectedId: this.state.selectedId, silent: true });
    }
    return Promise.all([
      this.loadMailbox(this.state.activeAccountId, 'inbox', { silent: true, backgroundOnly: true }),
      this.loadMailbox(this.state.activeAccountId, activeFolder, { selectedId: this.state.selectedId, silent: true }),
    ]);
  }

  connectionForAccount(accountId = this.state.activeAccountId) {
    return this.readConnections().find((item) => item && String(item.id) === String(accountId || '')) || null;
  }

  tokenForAccount(accountId = this.state.activeAccountId) {
    const connection = this.connectionForAccount(accountId);
    const connectionToken = connection ? String(connection.token || '').trim() : '';
    if (connectionToken) return connectionToken;
    if (String(accountId || '') === String(this.state.activeAccountId || '')) {
      return String(localStorage.getItem('qynboxActiveSessionToken') || '').trim();
    }
    return '';
  }

  authHeaders(accountId = this.state.activeAccountId) {
    const token = this.tokenForAccount(accountId);
    return token ? { Authorization: `Bearer ${token}` } : {};
  }

  async emailRequest(path, options = {}, accountId = this.state.activeAccountId) {
    const headers = Object.assign({}, this.authHeaders(accountId), options.headers || {});
    return this.request(this.getEmailBase(), path, { ...options, headers });
  }

  async request(base, path, { method = 'GET', query = null, body = null, headers = null } = {}) {
    const prefix = base.endsWith('/') ? base : `${base}/`;
    const url = new URL(path, prefix);
    if (query && typeof query === 'object') {
      Object.keys(query).forEach((key) => {
        const value = query[key];
        if (value === undefined || value === null || value === '') return;
        url.searchParams.set(key, String(value));
      });
    }
    const nextHeaders = Object.assign({}, headers || {});
    const payload = body ? JSON.stringify(body) : null;
    if (payload) {
      nextHeaders['Content-Type'] = 'application/json';
    }
    let response;
    try {
      response = await fetch(url, {
        method,
        headers: nextHeaders,
        body: payload,
        mode: 'cors',
      });
    } catch (error) {
      const cause = (error instanceof Error && error.message) ? error.message : 'unknown';
      throw new Error(`Network error for ${url}: ${cause}`);
    }

    let data = {};
    const raw = await response.text();
    if (raw) {
      try {
        data = JSON.parse(raw);
      } catch {
        data = { message: raw };
      }
    }

    if (!response.ok) {
      const detail = (data && (data.detail || data.message || data.error)) || `HTTP ${response.status}`;
      throw new Error(typeof detail === 'string' ? detail : 'Request failed');
    }
    return data;
  }

  toUiMessage(row) {
    const folder = String(row.logical_folder || 'inbox').trim().toLowerCase();
    const sender = String(row.sender || '').trim();
    const recipientsRaw = String(row.recipients || '').trim();
    const primaryRecipient = recipientsRaw.split(',').map((part) => String(part || '').trim()).filter(Boolean)[0] || '';
    const senderName = this.parseSenderName(sender) || this.parseSenderEmail(sender) || 'Unknown';
    const senderEmail = this.parseSenderEmail(sender) || '';
    const recipientName = this.parseSenderName(primaryRecipient) || this.parseSenderEmail(primaryRecipient) || recipientsRaw || 'Unknown';
    const recipientEmail = this.parseSenderEmail(primaryRecipient) || '';
    const name = folder === 'sent' ? recipientName : senderName;
    const email = folder === 'sent' ? recipientEmail : senderEmail;
    const id = String(row.provider_message_id || row.message_uid || '');
    const key = `${name}-${id}`;
    let labels = [];
    try {
      labels = Array.isArray(row.labels_json) ? row.labels_json : JSON.parse(String(row.labels_json || '[]'));
    } catch {
      labels = [];
    }
    labels = labels.map((label) => String(label).trim()).filter(Boolean).filter((label, index, arr) => arr.indexOf(label) === index);
    const primaryLabel = labels[0] || '';
    const bodyHtml = String(row.body_text || '');
    const snippetText = this.plainTextFromRichText(String(row.snippet || '')) || this.plainTextFromRichText(bodyHtml);
    return {
      id,
      providerMessageId: id,
      folder,
      name,
      initials: this.initialsFromName(name),
      color: this.colorFromSeed(key),
      email,
      recipients: recipientsRaw,
      subject: String(row.subject || '(No subject)'),
      snippet: snippetText,
      bodyText: bodyHtml,
      time: this.formatMessageTime(row.received_at || row.synced_at),
      unread: row.is_unread !== undefined ? Number(row.is_unread) > 0 : true,
      star: Number(row.is_important || 0) === 1,
      summary: String(row.subject || ''),
      label: primaryLabel,
      labelCol: primaryLabel ? this.labelColorForName(primaryLabel) : '#8A99A0',
      labels: labels.map((label) => {
        const color = this.labelColorForName(label);
        return {
          name: label,
          color,
          bg: `${color}1A`,
        };
      }),
      body: snippetText ? [snippetText] : [],
      replies: [],
    };
  }

  firstRecipientAddress(recipientsRaw) {
    const first = String(recipientsRaw || '').split(',').map((item) => item.trim()).filter(Boolean)[0] || '';
    return this.parseSenderEmail(first) || first;
  }

  replyAddressForMessage(message) {
    if (!message) return '';
    const folder = String(message.folder || '').trim().toLowerCase();
    const senderAddress = String(message.email || '').trim();
    const recipientAddress = this.firstRecipientAddress(message.recipients);
    if (folder === 'sent') {
      return recipientAddress || senderAddress;
    }
    return senderAddress || recipientAddress;
  }

  normalizeQynboxRecipients(rawTo) {
    const source = String(rawTo || '').trim();
    const recipients = [];
    const invalid = [];
    if (!source) return { recipients, invalid };
    const rawItems = source.split(/[,\n;]+/);
    const seen = new Set();
    for (const raw of rawItems) {
      let item = String(raw || '').trim();
      if (!item) continue;
      const angled = item.match(/<([^>]+)>/);
      if (angled && angled[1]) item = angled[1].trim();
      item = item.replace(/^["']|["']$/g, '').trim();
      if (!item) continue;
      if (!item.includes('@')) item = `${item}@qynbox.com`;
      const lowered = item.toLowerCase();
      const atIndex = lowered.lastIndexOf('@');
      const firstAt = lowered.indexOf('@');
      if (atIndex <= 0 || atIndex !== firstAt) {
        invalid.push(raw.trim());
        continue;
      }
      const user = lowered.slice(0, atIndex).trim();
      const domain = lowered.slice(atIndex + 1).trim();
      if (!user || domain !== 'qynbox.com') {
        invalid.push(raw.trim());
        continue;
      }
      if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(user)) {
        invalid.push(raw.trim());
        continue;
      }
      if (!seen.has(user)) {
        recipients.push(`${user}@qynbox.com`);
        seen.add(user);
      }
    }
    return { recipients, invalid };
  }

  calendarSlotFromText(raw) {
    const text = String(raw || '');
    const meridiemMatch = text.match(/\b(1[0-2]|[1-9])(?::([0-5]\d))?\s*(AM|PM)\b/i);
    if (meridiemMatch) {
      const hour = Number(meridiemMatch[1]);
      const minutes = meridiemMatch[2] ? `:${meridiemMatch[2]}` : '';
      return `${hour}${minutes} ${String(meridiemMatch[3] || '').toUpperCase()}`;
    }
    const militaryMatch = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
    if (!militaryMatch) return '';
    let hour = Number(militaryMatch[1]);
    const minutes = militaryMatch[2];
    const suffix = hour >= 12 ? 'PM' : 'AM';
    hour %= 12;
    if (hour === 0) hour = 12;
    return `${hour}:${minutes} ${suffix}`;
  }

  isoCalendarDate(date) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  normalizeCalendarDate(raw) {
    const value = String(raw || '').trim();
    if (!value) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    const dayFirstMatch = value.match(/^(\d{2})-(\d{2})-(\d{4})$/);
    if (dayFirstMatch) {
      const [, day, month, year] = dayFirstMatch;
      return `${year}-${month}-${day}`;
    }
    const dayFirstSlashMatch = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (dayFirstSlashMatch) {
      const [, day, month, year] = dayFirstSlashMatch;
      return `${year}-${month}-${day}`;
    }
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? '' : this.isoCalendarDate(parsed);
  }

  normalizeCalendarTime(raw) {
    const value = String(raw || '').trim();
    if (!value) return '';
    if (/^all\s*day$/i.test(value)) return 'All day';
    if (/^\d{1,2}:\d{2}$/.test(value)) {
      return this.calendarSlotFromText(value);
    }
    return this.calendarSlotFromText(value);
  }

  calendarTimeInputValue(raw) {
    const normalized = this.normalizeCalendarTime(raw);
    if (!normalized || normalized === 'All day') return '';
    const match = normalized.match(/^(\d{1,2})(?::(\d{2}))?\s(AM|PM)$/i);
    if (!match) return '';
    let hour = Number(match[1]);
    const minutes = String(match[2] || '00');
    const meridiem = String(match[3] || '').toUpperCase();
    if (meridiem === 'PM' && hour !== 12) hour += 12;
    if (meridiem === 'AM' && hour === 12) hour = 0;
    return `${String(hour).padStart(2, '0')}:${minutes}`;
  }

  formatCalendarTypedDate(raw) {
    const digits = String(raw || '').replace(/\D/g, '').slice(0, 8);
    if (!digits) return '';
    if (digits.length <= 2) return digits;
    if (digits.length <= 4) return `${digits.slice(0, 2)}-${digits.slice(2)}`;
    return `${digits.slice(0, 2)}-${digits.slice(2, 4)}-${digits.slice(4)}`;
  }

  formatCalendarTypedTime(raw) {
    const value = String(raw || '').replace(/[^\d:]/g, '');
    if (!value) return '';
    const digits = value.replace(/\D/g, '').slice(0, 4);
    if (value.includes(':')) {
      const [hourRaw, minuteRaw = ''] = value.split(':', 2);
      const hourDigits = hourRaw.replace(/\D/g, '').slice(0, 2);
      const minuteDigits = minuteRaw.replace(/\D/g, '').slice(0, 2);
      const allMinuteDigits = minuteRaw.replace(/\D/g, '');
      if (allMinuteDigits.length > 2) {
        if (digits.length <= 2) return digits;
        if (digits.length === 3) return `${digits.slice(0, 1)}:${digits.slice(1)}`;
        return `${digits.slice(0, 2)}:${digits.slice(2)}`;
      }
      if (!hourDigits) return '';
      if (!minuteDigits) return `${hourDigits}:`;
      return `${hourDigits}:${minuteDigits}`;
    }
    if (digits.length <= 2) return digits;
    if (digits.length === 3) {
      return `${digits.slice(0, 1)}:${digits.slice(1)}`;
    }
    return `${digits.slice(0, 2)}:${digits.slice(2)}`;
  }

  openNativePicker(id) {
    const input = document.getElementById(id);
    if (!input) return;
    if (typeof input.showPicker === 'function') {
      input.showPicker();
      return;
    }
    input.focus();
    input.click();
  }

  calendarIntentFromText(raw) {
    const text = String(raw || '');
    return /\b(meet|meeting|call|zoom|hangout|calendar|schedule|reschedule|invite|interview|appointment|demo|review|session|standup|webinar|workshop|sync)\b/i.test(text);
  }

  calendarDateFromText(raw, baseDate = new Date()) {
    const text = String(raw || '');
    if (!text.trim()) return '';
    const anchor = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate());
    if (/\btoday\b/i.test(text)) return this.isoCalendarDate(anchor);
    if (/\btomorrow\b/i.test(text)) {
      const tomorrow = new Date(anchor);
      tomorrow.setDate(tomorrow.getDate() + 1);
      return this.isoCalendarDate(tomorrow);
    }
    const weekdayNames = [
      ['sunday', 'sun'],
      ['monday', 'mon'],
      ['tuesday', 'tue'],
      ['wednesday', 'wed'],
      ['thursday', 'thu'],
      ['friday', 'fri'],
      ['saturday', 'sat'],
    ];
    for (let dayIndex = 0; dayIndex < weekdayNames.length; dayIndex += 1) {
      const [longName, shortName] = weekdayNames[dayIndex];
      const weekdayRegex = new RegExp(`\\b(${longName}|${shortName})\\b`, 'i');
      if (!weekdayRegex.test(text)) continue;
      const candidate = new Date(anchor);
      const currentDay = candidate.getDay();
      let offset = (dayIndex - currentDay + 7) % 7;
      if (offset === 0) offset = 7;
      candidate.setDate(candidate.getDate() + offset);
      return this.isoCalendarDate(candidate);
    }
    const monthMatch = text.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?\b/i);
    if (monthMatch) {
      const parsed = new Date(`${monthMatch[1]} ${monthMatch[2]} ${monthMatch[3] || anchor.getFullYear()}`);
      if (!Number.isNaN(parsed.getTime())) return this.isoCalendarDate(parsed);
    }
    const numericMatch = text.match(/\b(\d{1,2})[\/-](\d{1,2})(?:[\/-](\d{2,4}))?\b/);
    if (numericMatch) {
      let first = Number(numericMatch[1]);
      let second = Number(numericMatch[2]);
      let year = Number(numericMatch[3] || anchor.getFullYear());
      if (year < 100) year += 2000;
      let month = first;
      let day = second;
      if (first > 12) {
        day = first;
        month = second;
      }
      const parsed = new Date(year, month - 1, day);
      if (!Number.isNaN(parsed.getTime())) return this.isoCalendarDate(parsed);
    }
    return '';
  }

  calendarStartsAt(dateValue, timeValue) {
    const date = this.normalizeCalendarDate(dateValue);
    const time = this.normalizeCalendarTime(timeValue);
    if (!date || !time || time === 'All day') return 0;
    const match = time.match(/^(\d{1,2})(?::(\d{2}))?\s(AM|PM)$/i);
    if (!match) return 0;
    let hour = Number(match[1]);
    const minutes = Number(match[2] || '0');
    const meridiem = String(match[3] || '').toUpperCase();
    if (meridiem === 'PM' && hour !== 12) hour += 12;
    if (meridiem === 'AM' && hour === 12) hour = 0;
    const [year, month, day] = date.split('-').map((part) => Number(part));
    return new Date(year, month - 1, day, hour, minutes, 0, 0).getTime();
  }

  calendarEventFromMessage(message, { manual = false, draft = null } = {}) {
    if (!message) return null;
    const text = [message.subject, message.snippet, message.bodyText].filter(Boolean).join(' ');
    const detectedDate = draft && draft.date ? this.normalizeCalendarDate(draft.date) : this.calendarDateFromText(text);
    const detectedTime = draft && draft.time ? this.normalizeCalendarTime(draft.time) : this.normalizeCalendarTime(text);
    const looksCalendarRelated = this.calendarIntentFromText(text);
    if (!manual && (!looksCalendarRelated || (!detectedDate && !detectedTime))) {
      return null;
    }
    const slot = detectedTime || (detectedDate ? 'All day' : '');
    const date = detectedDate || (slot && slot !== 'All day' ? this.isoCalendarDate(new Date()) : '');
    if (!slot && !date) {
      return null;
    }
    const who = message.name || this.replyAddressForMessage(message) || 'Mail';
    const title = String((draft && draft.title) || message.subject || `Follow up with ${who}`).trim();
    const parts = [];
    if (date) parts.push(date);
    parts.push(slot || 'All day');
    parts.push(manual ? 'Added from mail' : 'Auto-added from mail');
    if (who) parts.push(who);
    return {
      id: manual ? `manual-${String(message.id || title)}` : `mail-${String(message.id || `${date}-${slot}-${title}`)}`,
      sourceMessageId: String(message.id || ''),
      time: slot || 'All day',
      date,
      title,
      sub: parts.filter(Boolean).join(' - '),
      color: '#7C5CFF',
      bg: 'rgba(124,92,255,.12)',
      startsAtMs: this.calendarStartsAt(date, slot),
      auto: !manual,
    };
  }

  isCalendarEventLinked(messageId) {
    return (this.state.linkedCalendarEvents || []).some((event) => event.sourceMessageId === String(messageId || ''));
  }

  mergeCalendarSourceMessages(previousSourceMessages = {}, messages = [], folderKey = '') {
    const next = { ...(previousSourceMessages || {}) };
    if (folderKey && folderKey !== 'important') {
      Object.keys(next).forEach((key) => {
        if (String(next[key]?.folder || '') === folderKey) {
          delete next[key];
        }
      });
    }
    (messages || []).forEach((message) => {
      if (!message || !message.id) return;
      next[String(message.id)] = { ...message };
    });
    return next;
  }

  mergedCalendarEvents(existingEvents = [], sourceMessages = {}) {
    const detectedEvents = Object.values(sourceMessages || {})
      .map((message) => this.calendarEventFromMessage(message))
      .filter(Boolean)
      .sort((a, b) => {
        const left = Number(a.startsAtMs || 0);
        const right = Number(b.startsAtMs || 0);
        if (left !== right) return left - right;
        return String(a.title || '').localeCompare(String(b.title || ''));
      });
    const manualEvents = (existingEvents || []).filter((event) => event && !event.auto);
    return [...manualEvents, ...detectedEvents]
      .filter((event, index, arr) => arr.findIndex((item) => item.id === event.id) === index)
      .slice(0, 64);
  }

  triggerCalendarAlerts() {
    const now = Date.now();
    const alerted = this.state.calendarAlertedIds || {};
    let nextAlerted = null;
    (this.state.linkedCalendarEvents || []).forEach((event) => {
      if (!event || !event.id || !event.startsAtMs || alerted[event.id]) return;
      if (now < event.startsAtMs || now > event.startsAtMs + 60000) return;
      if (!nextAlerted) nextAlerted = { ...alerted };
      nextAlerted[event.id] = true;
      const body = event.sub || `${event.time || 'Now'} meeting`;
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          new Notification(event.title || 'Qynbox meeting', { body });
        } catch (error) {
        }
      }
      this.notify(`${event.title || 'Meeting'} is starting now`);
    });
    if (nextAlerted) {
      this.setState({ calendarAlertedIds: nextAlerted });
    }
  }

  ensureCalendarAlertLoop() {
    if (this.calendarAlertLoopStarted) return;
    this.calendarAlertLoopStarted = true;
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      try {
        void Notification.requestPermission();
      } catch (error) {
      }
    }
    this.calendarAlertTimer = window.setInterval(() => this.triggerCalendarAlerts(), 30000);
  }

  calendarDateKey(date) {
    return this.isoCalendarDate(date);
  }

  calendarDateLabel(dateKey, { weekday = false, month = 'short', day = 'numeric', year = undefined } = {}) {
    const date = new Date(`${dateKey}T00:00:00`);
    if (Number.isNaN(date.getTime())) return dateKey;
    return date.toLocaleDateString(undefined, {
      weekday: weekday ? 'long' : undefined,
      month,
      day,
      year,
    });
  }

  formatCalendarDateDisplay(raw) {
    const dateKey = this.normalizeCalendarDate(raw);
    if (!dateKey) return 'dd-mm-yyyy';
    const [year, month, day] = dateKey.split('-');
    return `${day}-${month}-${year}`;
  }

  calendarStartOfWeek(date) {
    const base = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const day = base.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    base.setDate(base.getDate() + diff);
    return base;
  }

  calendarEndOfWeek(date) {
    const end = this.calendarStartOfWeek(date);
    end.setDate(end.getDate() + 6);
    return end;
  }

  shiftCalendarFocus(baseDateKey, view, delta) {
    const baseDate = new Date(`${this.normalizeCalendarDate(baseDateKey) || this.isoCalendarDate(new Date())}T00:00:00`);
    if (Number.isNaN(baseDate.getTime())) return this.isoCalendarDate(new Date());
    if (view === 'month') {
      const target = new Date(baseDate.getFullYear(), baseDate.getMonth() + delta, 1);
      return this.isoCalendarDate(target);
    }
    const target = new Date(baseDate);
    target.setDate(target.getDate() + (view === 'week' ? delta * 7 : delta));
    return this.isoCalendarDate(target);
  }

  calendarFocusWithMonthYear(baseDateKey, monthIndex, yearValue) {
    const baseDate = new Date(`${this.normalizeCalendarDate(baseDateKey) || this.isoCalendarDate(new Date())}T00:00:00`);
    const month = Number(monthIndex);
    const year = Number(yearValue);
    if (Number.isNaN(baseDate.getTime()) || Number.isNaN(month) || Number.isNaN(year)) {
      return this.isoCalendarDate(new Date());
    }
    const targetDay = Math.min(
      baseDate.getDate(),
      new Date(year, month + 1, 0).getDate()
    );
    return this.isoCalendarDate(new Date(year, month, targetDay));
  }

  adjustFolderCounts(changes = {}) {
    this.setState((prev) => {
      const next = { ...(prev.folderCounts || {}) };
      for (const [folder, deltaRaw] of Object.entries(changes)) {
        const delta = Number(deltaRaw || 0);
        if (!folder || !delta) continue;
        const current = Number(next[folder] || 0);
        next[folder] = Math.max(0, current + delta);
      }
      return { folderCounts: next };
    });
  }

  colorFromSeed(seed) {
    const palette = ['#2E8BFF', '#06C6A9', '#FF8A4A', '#7C5CFF', '#06A98E', '#F24E1E'];
    let n = 0;
    for (let i = 0; i < String(seed).length; i += 1) {
      n = (n * 31 + String(seed).charCodeAt(i)) % 2147483647;
    }
    return palette[Math.abs(n) % palette.length];
  }

  plainTextFromRichText(value) {
    const raw = String(value || '');
    if (!raw) return '';
    const normalized = raw
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/div>/gi, '\n')
      .replace(/<\/p>/gi, '\n');
    if (typeof DOMParser === 'undefined') {
      return normalized.replace(/<[^>]+>/g, '').replace(/\n{3,}/g, '\n\n').trim();
    }
    const doc = new DOMParser().parseFromString(`<div>${normalized}</div>`, 'text/html');
    return String(doc.body.textContent || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
  }

  renderRichTextContent(value) {
    const raw = String(value || '');
    const blockStyle = { margin: '0 0 16px', whiteSpace: 'pre-wrap', wordBreak: 'break-word' };
    if (!raw) {
      return React.createElement('p', { key: 'empty', style: blockStyle }, '');
    }
    if (!/[<][a-z!/]/i.test(raw)) {
      return React.createElement(
        React.Fragment,
        null,
        ...raw.split(/\n{2,}/).map((part, index) => React.createElement('p', { key: `plain-${index}`, style: blockStyle }, part)),
      );
    }
    if (typeof DOMParser === 'undefined') {
      return React.createElement('p', { key: 'fallback', style: blockStyle }, this.plainTextFromRichText(raw));
    }
    const doc = new DOMParser().parseFromString(`<div>${raw}</div>`, 'text/html');
    const walk = (node, key) => {
      if (!node) return null;
      if (node.nodeType === 3) return node.textContent;
      if (node.nodeType !== 1) return null;
      const children = Array.from(node.childNodes).map((child, index) => walk(child, `${key}-${index}`)).filter((child) => child !== null && child !== undefined);
      const tag = String(node.tagName || '').toUpperCase();
      if (tag === 'B' || tag === 'STRONG') return React.createElement('strong', { key }, ...children);
      if (tag === 'I' || tag === 'EM') return React.createElement('em', { key }, ...children);
      if (tag === 'U') return React.createElement('u', { key }, ...children);
      if (tag === 'S' || tag === 'STRIKE') return React.createElement('s', { key }, ...children);
      if (tag === 'BR') return React.createElement('br', { key });
      if (tag === 'DIV' || tag === 'P') {
        return React.createElement('p', { key, style: blockStyle }, ...(children.length ? children : [React.createElement('br', { key: `${key}-br` })]));
      }
      return React.createElement(React.Fragment, { key }, ...children);
    };
    const bodyRoot = doc.body.firstChild || doc.body;
    const nodes = Array.from(bodyRoot.childNodes).map((node, index) => walk(node, `rich-${index}`)).filter((node) => node !== null && node !== undefined);
    return React.createElement(React.Fragment, null, ...(nodes.length ? nodes : [React.createElement('p', { key: 'rich-empty', style: blockStyle }, this.plainTextFromRichText(raw))]));
  }

  initialsFromName(value) {
    const tokens = String(value || '').split(' ').filter(Boolean);
    if (!tokens.length) return 'NA';
    if (tokens.length === 1) return (tokens[0][0] || '?').toUpperCase();
    return `${(tokens[0][0] || '').toUpperCase()}${(tokens[1][0] || '').toUpperCase()}`;
  }

  parseSenderName(value) {
    const source = String(value || '').trim();
    if (!source) return '';
    const match = source.match(/^(?:\"?)([^<\"]+)(?:\"?)/);
    return match && match[1] ? match[1].trim() : '';
  }

  parseSenderEmail(value) {
    const source = String(value || '').trim();
    const match = source.match(/<([^>]+)>/);
    return match ? match[1].trim() : source;
  }

  formatMessageTime(raw) {
    if (!raw) return '';
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  isGoogleAccount(accountId = this.state.activeAccountId) {
    const account = (this.state.accounts || []).find((item) => String(item.id || '') === String(accountId || '')) || null;
    return String(account?.authType || '').trim().toLowerCase() === 'google';
  }

  toUiGoogleMessage(row, folder = 'inbox') {
    const id = String(row.id || '');
    const fromName = String(row.fromName || '').trim();
    const fromEmail = String(row.fromEmail || '').trim();
    const name = fromName || fromEmail || 'Unknown';
    const email = fromEmail || '';
    const subject = String(row.subject || '(No subject)');
    const snippet = String(row.snippet || '').trim();
    const bodyText = String(row.bodyHtml || row.bodyText || snippet || '').trim();
    const key = `google-${id || `${name}-${subject}`}`;
    return {
      id,
      providerMessageId: id,
      folder: String(folder || 'inbox').trim().toLowerCase() || 'inbox',
      name,
      initials: this.initialsFromName(name),
      color: this.colorFromSeed(key),
      email,
      recipients: '',
      subject,
      snippet,
      bodyText,
      time: this.formatMessageTime(row.date),
      unread: !!row.unread,
      star: false,
      summary: subject,
      label: '',
      labelCol: '#8A99A0',
      labels: [],
      body: snippet ? [snippet] : [],
      replies: [],
      gmailReadonly: true,
    };
  }

  normalizeAccount(row, index) {
    const email = String(row.email_address || '').trim();
    const base = email.split('@')[0] || 'user';
    const combinedName = [row.first_name, row.last_name].map((part) => String(part || '').trim()).filter(Boolean).join(' ');
    const display = row.display_name || combinedName || row.name || base.replace(/\b\w/g, (ch) => ch.toUpperCase());
    return {
      id: String(row.id || '').trim(),
      email,
      name: display,
      initial: (display[0] || '?').toUpperCase(),
      grad: this.accountPalette[index % this.accountPalette.length] || this.accountPalette[0],
      createdAt: row.created_at,
      authType: String(row.auth_type || '').trim(),
      firstName: String(row.first_name || '').trim(),
      lastName: String(row.last_name || '').trim(),
      displayName: String(row.display_name || display || '').trim(),
      profileImage: String(row.profile_image || '').trim(),
      timezoneName: String(row.timezone_name || '').trim() || 'UTC',
      themePref: String(row.theme_pref || '').trim() || 'system',
      notificationPref: String(row.notification_pref || '').trim() || 'all',
    };
  }

  async refreshAccounts({ preferAccountId } = {}) {
    this.setState({ loadingAccounts: true });
    try {
      const savedConnections = this.readConnections().filter((item) => item && item.id && item.token);
      const rows = [];
      for (const connection of savedConnections) {
        try {
          const data = await this.request(this.getEmailBase(), `/v1/email/accounts/${encodeURIComponent(connection.id)}`, {
            headers: { Authorization: `Bearer ${connection.token}` },
          });
          if (data && data.account) {
            rows.push({ ...data.account, _token: connection.token });
          }
        } catch (error) {
        }
      }
      try {
        const gmailStatus = await this.request(this.getGoogleApiBase(), '/api/status');
        if (gmailStatus && gmailStatus.connected) {
          rows.push({
            id: 'gmail-oauth',
            email_address: String(gmailStatus.emailAddress || 'gmail.connected').trim() || 'gmail.connected',
            display_name: String(gmailStatus.emailAddress || 'Connected Gmail').trim() || 'Connected Gmail',
            auth_type: 'google',
            timezone_name: this.browserTimezone(),
            theme_pref: 'system',
            notification_pref: 'all',
            _token: '',
          });
        }
      } catch (error) {
      }
      const accounts = rows.map((row, index) => ({ ...this.normalizeAccount(row, index), token: row._token || '' }));
      this.saveConnections(accounts.map((account) => ({ id: account.id, email: account.email, token: account.token || '' })));
      let activeAccountId = preferAccountId || this.state.activeAccountId;
      if (!activeAccountId && accounts.length > 0) {
        activeAccountId = accounts[0].id;
      }
      if (activeAccountId && !accounts.some((item) => item.id === activeAccountId)) {
        activeAccountId = accounts[0] ? accounts[0].id : null;
      }
      const activeAccount = activeAccountId ? (accounts.find((item) => item.id === activeAccountId) || null) : null;
      this.setState({
        accounts,
        activeAccountId,
        loadingAccounts: false,
        ...this.settingsStateFromAccount(activeAccount),
      });
      localStorage.setItem('qynboxActiveSessionToken', this.tokenForAccount(activeAccountId) || '');
      if (activeAccountId) {
        this.loadWorkspaceState(activeAccountId);
        await this.loadMailbox(activeAccountId, this.state.activeFolder || 'inbox');
      } else {
        this.setState({ emails: [], selectedId: null, selectedMessageCache: null, folderCounts: {}, ...this.settingsStateFromAccount(null) });
      }
    } catch (error) {
      this.setState({ loadingAccounts: false });
      this.notify(error instanceof Error ? error.message : 'Failed to load accounts');
    }
  }

  async loadMailbox(accountId = this.state.activeAccountId, folder = this.state.activeFolder || 'inbox', options = {}) {
    if (!accountId) {
      this.setState({ emails: [], selectedId: null, selectedIds: [], selectedMessageCache: null, loadingMessages: false, moreOpen: false, replyText: '' });
      return;
    }
    if (this.isGoogleAccount(accountId)) {
      await this.loadGoogleMailbox(accountId, folder, options);
      return;
    }
    const uiFolder = folder || 'inbox';
    const backendFolder = this.uiToBackendFolder(uiFolder);
    const preserveCurrentSelection =
      accountId === this.state.activeAccountId &&
      uiFolder === (this.state.activeFolder || 'inbox');
    const preferredSelectedId = options && Object.prototype.hasOwnProperty.call(options, 'selectedId')
      ? (options.selectedId ? String(options.selectedId) : null)
      : (preserveCurrentSelection && this.state.selectedId ? String(this.state.selectedId) : null);
    this.setState({ loadingMessages: options.silent ? this.state.loadingMessages : true });
    try {
      const data = await this.emailRequest(`/v1/email/accounts/${encodeURIComponent(accountId)}/messages`, {
        query: {
          folder: backendFolder,
          limit: 120,
          offset: 0,
        },
      });
      if (!data || data.ok === false) {
        throw new Error(data?.error || 'Failed to fetch messages');
      }
      const source = Array.isArray(data.messages) ? data.messages : [];
      const emails = source.map((row) => this.toUiMessage(row));
      const nextSeenInboxMessageIds = backendFolder === 'inbox'
        ? this.registerInboxNotifications(emails, accountId, options)
        : (this.state.seenInboxMessageIds || []);
      const selectedId = preferredSelectedId && emails.some((item) => item.id === preferredSelectedId)
        ? preferredSelectedId
        : null;
      const selectedIds = selectedId ? [selectedId] : [];
      if (options.backgroundOnly) {
        this.setState((prev) => ({
          calendarSourceMessages: (() => {
            const folderKey = uiFolder === 'important' ? 'important' : backendFolder;
            return this.mergeCalendarSourceMessages(prev.calendarSourceMessages || {}, emails, folderKey);
          })(),
          linkedCalendarEvents: (() => {
            const folderKey = uiFolder === 'important' ? 'important' : backendFolder;
            const nextSources = this.mergeCalendarSourceMessages(prev.calendarSourceMessages || {}, emails, folderKey);
            const linkedCalendarEvents = this.mergedCalendarEvents(prev.linkedCalendarEvents || [], nextSources);
            this.persistWorkspaceState({ linkedCalendarEvents }, accountId);
            return linkedCalendarEvents;
          })(),
          loadingMessages: false,
          selectedIds,
          selectedMessageCache: selectedId ? (emails.find((item) => item.id === selectedId) || prev.selectedMessageCache || null) : null,
          seenInboxMessageIds: nextSeenInboxMessageIds,
          folderCounts: {
            ...(prev.folderCounts || {}),
            [uiFolder === 'important' ? 'important' : backendFolder]: backendFolder === 'inbox'
              ? emails.filter((item) => item.unread).length
              : emails.length,
          },
        }));
        return;
      }
      this.setState((prev) => ({
        calendarSourceMessages: (() => {
          const folderKey = uiFolder === 'important' ? 'important' : backendFolder;
          return this.mergeCalendarSourceMessages(prev.calendarSourceMessages || {}, emails, folderKey);
        })(),
        linkedCalendarEvents: (() => {
          const folderKey = uiFolder === 'important' ? 'important' : backendFolder;
          const nextSources = this.mergeCalendarSourceMessages(prev.calendarSourceMessages || {}, emails, folderKey);
          const linkedCalendarEvents = this.mergedCalendarEvents(prev.linkedCalendarEvents || [], nextSources);
          this.persistWorkspaceState({ linkedCalendarEvents }, accountId);
          return linkedCalendarEvents;
        })(),
        emails,
        selectedId,
        selectedIds,
        selectedMessageCache: selectedId ? (emails.find((item) => item.id === selectedId) || prev.selectedMessageCache || null) : null,
        loadingMessages: false,
        moreOpen: false,
        replyText: '',
        seenInboxMessageIds: nextSeenInboxMessageIds,
        folderCounts: {
          ...(prev.folderCounts || {}),
          [uiFolder === 'important' ? 'important' : backendFolder]: backendFolder === 'inbox'
            ? emails.filter((item) => item.unread).length
            : emails.length,
        },
      }));
    } catch (error) {
      this.setState({ loadingMessages: false });
      this.notify(error instanceof Error ? error.message : 'Failed to refresh mailbox');
    }
  }
  async loadGoogleMailbox(accountId = this.state.activeAccountId, folder = this.state.activeFolder || 'inbox', options = {}) {
    const uiFolder = folder || 'inbox';
    const backendFolder = this.uiToBackendFolder(uiFolder);
    const preserveCurrentSelection =
      accountId === this.state.activeAccountId &&
      uiFolder === (this.state.activeFolder || 'inbox');
    const preferredSelectedId = options && Object.prototype.hasOwnProperty.call(options, 'selectedId')
      ? (options.selectedId ? String(options.selectedId) : null)
      : (preserveCurrentSelection && this.state.selectedId ? String(this.state.selectedId) : null);
    this.setState({ loadingMessages: options.silent ? this.state.loadingMessages : true });
    try {
      const data = backendFolder === 'inbox'
        ? await this.request(this.getGoogleApiBase(), '/api/emails')
        : { ok: true, emails: [] };
      if (!data || data.ok === false) {
        throw new Error(data?.error || 'Failed to fetch Gmail inbox');
      }
      const source = Array.isArray(data.emails) ? data.emails : [];
      const emails = source.map((row) => this.toUiGoogleMessage(row, backendFolder));
      const nextSeenInboxMessageIds = backendFolder === 'inbox'
        ? this.registerInboxNotifications(emails, accountId, options)
        : (this.state.seenInboxMessageIds || []);
      const selectedId = preferredSelectedId && emails.some((item) => item.id === preferredSelectedId)
        ? preferredSelectedId
        : null;
      const selectedIds = selectedId ? [selectedId] : [];
      this.setState((prev) => ({
        calendarSourceMessages: (() => {
          const folderKey = uiFolder === 'important' ? 'important' : backendFolder;
          return this.mergeCalendarSourceMessages(prev.calendarSourceMessages || {}, emails, folderKey);
        })(),
        linkedCalendarEvents: (() => {
          const folderKey = uiFolder === 'important' ? 'important' : backendFolder;
          const nextSources = this.mergeCalendarSourceMessages(prev.calendarSourceMessages || {}, emails, folderKey);
          const linkedCalendarEvents = this.mergedCalendarEvents(prev.linkedCalendarEvents || [], nextSources);
          this.persistWorkspaceState({ linkedCalendarEvents }, accountId);
          return linkedCalendarEvents;
        })(),
        emails: options.backgroundOnly ? prev.emails : emails,
        selectedId: options.backgroundOnly ? prev.selectedId : selectedId,
        selectedIds,
        selectedMessageCache: selectedId ? (emails.find((item) => item.id === selectedId) || prev.selectedMessageCache || null) : (options.backgroundOnly ? prev.selectedMessageCache : null),
        loadingMessages: false,
        moreOpen: options.backgroundOnly ? prev.moreOpen : false,
        replyText: options.backgroundOnly ? prev.replyText : '',
        seenInboxMessageIds: nextSeenInboxMessageIds,
        folderCounts: {
          ...(prev.folderCounts || {}),
          [uiFolder === 'important' ? 'important' : backendFolder]: backendFolder === 'inbox'
            ? emails.filter((item) => item.unread).length
            : emails.length,
        },
      }));
    } catch (error) {
      this.setState({ loadingMessages: false });
      this.notify(error instanceof Error ? error.message : 'Failed to refresh Gmail inbox');
    }
  }
  async loadGoogleMessageDetail(messageId) {
    if (!messageId) return;
    try {
      const data = await this.request(this.getGoogleApiBase(), `/api/emails/${encodeURIComponent(messageId)}`);
      if (!data || data.ok === false || !data.email) {
        throw new Error(data?.error || 'Failed to load Gmail message');
      }
      const detail = this.toUiGoogleMessage(data.email, 'inbox');
      this.setState((prev) => {
        const emails = (prev.emails || []).map((item) => item.id === detail.id ? { ...item, ...detail, unread: item.unread } : item);
        return {
          emails,
          selectedMessageCache: (prev.selectedId && String(prev.selectedId) === String(detail.id))
            ? (emails.find((item) => item.id === detail.id) || { ...detail })
            : prev.selectedMessageCache,
        };
      });
    } catch (error) {
      this.notify(error instanceof Error ? error.message : 'Failed to load Gmail message');
    }
  }
  async syncActiveMailbox(accountId = this.state.activeAccountId) {
    if (!accountId) return;
    try {
      await this.emailRequest(`/v1/email/accounts/${encodeURIComponent(accountId)}/sync`, {
        method: 'POST',
        body: { folders: this.syncFolders },
      }, accountId);
      await this.loadMailbox(accountId, this.state.activeFolder || 'inbox', { selectedId: this.state.selectedId });
    } catch (error) {
      this.notify(error instanceof Error ? error.message : 'Mailbox sync failed');
    }
  }

  async switchFolder(folder) {
    if (!folder) return;
    this.setState({ activeFolder: folder, selectedId: null, selectedIds: [], selectedMessageCache: null, moreOpen: false, replyText: '' });
    await this.loadMailbox(this.state.activeAccountId, folder);
  }

  async switchAccount(accountId) {
    if (!accountId || accountId === this.state.activeAccountId) return;
    const nextAccount = this.state.accounts.find((item) => item.id === accountId) || null;
    localStorage.setItem('qynboxActiveAccountId', accountId);
    localStorage.setItem('qynboxActiveEmail', nextAccount ? nextAccount.email : '');
    localStorage.setItem('qynboxActiveSessionToken', this.tokenForAccount(accountId) || '');
    this.setState({ activeAccountId: accountId, selectedId: null, selectedIds: [], selectedMessageCache: null, ...this.settingsStateFromAccount(nextAccount) });
    this.loadWorkspaceState(accountId);
    await this.loadMailbox(accountId, this.state.activeFolder || 'inbox');
  }

  activeAccount() {
    return this.state.accounts.find((a) => a.id === this.state.activeAccountId) || null;
  }

  patchSelectedMessage(messageId, updater, { remove = false, clearReply = false, keepSelected = false } = {}) {
    this.setState((prev) => {
      const targetId = String(messageId || '').trim();
      const pendingSelectedIds = remove
        ? (prev.selectedIds || []).filter((item) => String(item || '').trim() !== targetId)
        : (prev.selectedIds || []);
      const selectedId = remove
        ? (prev.selectedId === targetId ? (pendingSelectedIds[0] || null) : prev.selectedId)
        : (keepSelected ? targetId : prev.selectedId);
      const index = (prev.emails || []).findIndex((item) => item.id === messageId);
      if (index === -1) {
        return {
          selectedId,
          selectedIds: pendingSelectedIds,
          selectedMessageCache: keepSelected ? prev.selectedMessageCache : prev.selectedMessageCache,
          moreOpen: false,
          replyText: clearReply ? '' : prev.replyText,
        };
      }
      const emails = prev.emails.slice();
      const current = emails[index];
      if (remove) {
        emails.splice(index, 1);
      } else {
        emails[index] = updater ? updater(current) : current;
      }
      return {
        emails,
        selectedId,
        selectedIds: this.normalizeMessageIds(keepSelected || selectedId ? [selectedId, ...pendingSelectedIds] : pendingSelectedIds),
        selectedMessageCache: remove ? (selectedId === null ? null : prev.selectedMessageCache) : (emails.find((item) => item.id === selectedId) || prev.selectedMessageCache || null),
        moreOpen: false,
        replyText: clearReply || selectedId === null ? '' : prev.replyText,
      };
    });
  }

  normalizeMessageIds(values = []) {
    const seen = new Set();
    return (Array.isArray(values) ? values : []).map((item) => String(item || '').trim())
      .filter((item) => {
        if (!item || seen.has(item)) return false;
        seen.add(item);
        return true;
      });
  }

  resolveMessageIds(values = []) {
    const wanted = new Set(this.normalizeMessageIds(values));
    return this.state.emails
      .map((item) => String(item.id || '').trim())
      .filter((item) => wanted.has(item));
  }

  selectedMessageIds() {
    return this.resolveMessageIds(this.state.selectedIds);
  }

  labelActionTargetIds(messageIds) {
    const fromArg = this.resolveMessageIds(Array.isArray(messageIds) ? messageIds : []);
    const fromState = this.selectedMessageIds();
    if (fromArg.length) return fromArg;
    if (fromState.length) return fromState;
    return this.state.selectedId ? [this.state.selectedId] : [];
  }

  normalizeLabelChange(current, normalizedLabel, mode = 'toggle') {
    const currentLabels = this.messageLabelNames(current);
    let nextLabels = currentLabels;
    if (mode === 'clear') {
      nextLabels = [];
    } else if (mode === 'add') {
      nextLabels = this.labelNamesEqual(normalizedLabel, '') ? currentLabels : this.normalizeLabelNames([...currentLabels, normalizedLabel]);
    } else if (mode === 'remove') {
      nextLabels = this.normalizeLabelNames(currentLabels.filter((item) => !this.labelNamesEqual(item, normalizedLabel)));
    } else if (mode === 'toggle') {
      if (currentLabels.some((item) => this.labelNamesEqual(item, normalizedLabel))) {
        nextLabels = currentLabels.filter((item) => !this.labelNamesEqual(item, normalizedLabel));
      } else {
        nextLabels = this.normalizeLabelNames([...currentLabels, normalizedLabel]);
      }
    }
    const normalizedLabels = this.normalizeLabelNames(nextLabels);
    return {
      label: normalizedLabels[0] || '',
      labelCol: normalizedLabels[0] ? this.labelColorForName(normalizedLabels[0]) : '#8A99A0',
      labels: normalizedLabels.map((item) => ({ name: item, color: this.labelColorForName(item) })),
    };
  }

  toggleMessageSelection(messageId) {
    const targetId = String(messageId || '').trim();
    if (!targetId) return;
    this.setState((prev) => {
      const selectedIds = this.resolveMessageIds((prev.selectedIds || []).concat(prev.selectedId || []));
      const hasTarget = selectedIds.includes(targetId);
      const nextIds = hasTarget ? selectedIds.filter((item) => item !== targetId) : this.normalizeMessageIds([...selectedIds, targetId]);
      const nextId = nextIds.includes(prev.selectedId || '') ? prev.selectedId : (nextIds[0] || null);
      const selectedMessageCache = nextId ? (prev.emails.find((item) => item.id === nextId) || prev.selectedMessageCache || null) : null;
      return {
        selectedId: nextId,
        selectedIds: nextIds,
        selectedMessageCache,
      };
    });
  }

  async markMessageRead(message) {
    const account = this.activeAccount();
    if (this.isGoogleAccount(account?.id)) return;
    if (!account || !account.id || !message || !message.providerMessageId || !message.unread) return;
    const sourceFolder = String(message.folder || '').toLowerCase();
    try {
      await this.emailRequest(`/v1/email/accounts/${encodeURIComponent(account.id)}/messages/action`, {
        method: 'POST',
        body: {
          provider_message_id: message.providerMessageId,
          action: 'read',
        },
      }, account.id);
      this.patchSelectedMessage(message.id, (current) => ({
        ...current,
        unread: false,
      }), { keepSelected: true });
      if (sourceFolder === 'inbox') {
        this.adjustFolderCounts({ inbox: -1 });
      }
    } catch (error) {
      this.notify(error instanceof Error ? error.message : 'Failed to mark message as read');
    }
  }

  async performMessageAction(action, message) {
    const account = this.activeAccount();
    if (!account || !account.id) {
      this.notify('Connect a Qynbox ID first');
      return;
    }
    if (!message || !message.providerMessageId) {
      this.notify('Select a message first');
      return;
    }
    const normalizedAction = String(action || '').toLowerCase();
    const activeFolder = this.state.activeFolder || 'inbox';
    const sourceFolder = String(message.folder || this.uiToBackendFolder(activeFolder) || 'inbox').toLowerCase();
    const targetFolder = normalizedAction === 'delete' ? 'deleted' : normalizedAction;
    try {
      await this.emailRequest(`/v1/email/accounts/${encodeURIComponent(account.id)}/messages/action`, {
        method: 'POST',
        body: {
          provider_message_id: message.providerMessageId,
          action,
        },
      }, account.id);
      if (normalizedAction === 'important') {
        const nextStar = !message.star;
        const importantDelta = nextStar ? 1 : -1;
        this.adjustFolderCounts({ important: importantDelta });
        if (activeFolder === 'important' && !nextStar) {
          this.patchSelectedMessage(message.id, null, { remove: true, clearReply: true });
        } else {
          this.patchSelectedMessage(message.id, (current) => ({
            ...current,
            star: !current.star,
          }), { keepSelected: true });
        }
      } else if (normalizedAction === 'unread' || normalizedAction === 'read') {
        const nextUnread = normalizedAction === 'unread';
        if (sourceFolder === 'inbox' && !!message.unread !== nextUnread) {
          this.adjustFolderCounts({ inbox: nextUnread ? 1 : -1 });
        }
        this.patchSelectedMessage(message.id, (current) => ({
          ...current,
          unread: nextUnread,
        }), { keepSelected: true });
      } else {
        const sourceCountKey = sourceFolder;
        const targetCountKey = targetFolder;
        const wasInImportant = !!message.star && sourceFolder !== 'deleted';
        const willBeInImportant = !!message.star && targetFolder !== 'deleted';
        const countChanges = {};
        if (sourceCountKey === 'important') {
          countChanges.important = (countChanges.important || 0) - 1;
        }
        if (sourceCountKey && sourceCountKey !== targetCountKey) {
          countChanges[sourceCountKey] = (countChanges[sourceCountKey] || 0) - 1;
          countChanges[targetCountKey] = (countChanges[targetCountKey] || 0) + 1;
        } else if (normalizedAction === 'delete' && sourceCountKey === 'deleted') {
          countChanges.deleted = (countChanges.deleted || 0) - 1;
        }
        if (wasInImportant !== willBeInImportant) {
          countChanges.important = (countChanges.important || 0) + (willBeInImportant ? 1 : -1);
        }
        this.adjustFolderCounts(countChanges);
        if (activeFolder === 'important' && willBeInImportant) {
          this.patchSelectedMessage(message.id, (current) => ({
            ...current,
            folder: targetFolder,
            unread: normalizedAction === 'delete' ? false : current.unread,
          }), { keepSelected: true, clearReply: normalizedAction === 'delete' });
        } else {
          this.patchSelectedMessage(message.id, null, { remove: true, clearReply: true });
        }
      }
      this.setState((prev) => {
        const nextSources = { ...(prev.calendarSourceMessages || {}) };
        const cacheKey = String(message.id || '');
        const previous = nextSources[cacheKey] || message;
        if (normalizedAction === 'delete' || targetFolder === 'deleted') {
          delete nextSources[cacheKey];
        } else if (cacheKey) {
          nextSources[cacheKey] = {
            ...previous,
            ...message,
            folder: targetFolder,
            star: normalizedAction === 'important' ? !message.star : !!message.star,
            unread: normalizedAction === 'unread' ? true : normalizedAction === 'read' ? false : !!message.unread,
          };
        }
        return {
          calendarSourceMessages: nextSources,
          linkedCalendarEvents: this.mergedCalendarEvents(prev.linkedCalendarEvents || [], nextSources),
        };
      });
      const actionNotice = {
        archive: 'Moved to archive',
        delete: activeFolder === 'trash' ? 'Deleted permanently' : 'Moved to trash',
        important: 'Importance updated',
        unread: 'Marked as unread',
        read: 'Marked as read',
        snoozed: 'Moved to snoozed',
        inbox: 'Moved to inbox',
      };
      this.notify(actionNotice[normalizedAction] || `${action} completed`);
    } catch (error) {
      this.notify(error instanceof Error ? error.message : `Failed to run ${action}`);
    }
  }

  async performLabelAction(label, mode = 'toggle', messageIds = null) {
    const account = this.activeAccount();
    const normalizedLabel = this.normalizeLabelName(label);
    const normalizedMode = String(mode || 'toggle').trim().toLowerCase();
    const targetIds = this.labelActionTargetIds(messageIds);
    if (!account || !account.id) {
      this.notify('Connect a Qynbox ID first');
      return;
    }
    if (this.isGoogleAccount(account.id)) {
      this.notify('Connected Gmail is read-only in this version');
      return;
    }
    if (!targetIds.length) {
      this.notify('Select a message first');
      return;
    }
    const validMessages = targetIds
      .map((id) => this.state.emails.find((m) => m.id === id))
      .filter((message) => message && message.providerMessageId);
    if (!validMessages.length) {
      this.notify('Select a message first');
      return;
    }
    if (!['add', 'remove', 'toggle', 'clear'].includes(normalizedMode)) {
      this.notify('Invalid label action');
      return;
    }
    try {
      const updatedIds = [];
      const failedIds = [];
      for (const message of validMessages) {
        try {
          await this.emailRequest(`/v1/email/accounts/${encodeURIComponent(account.id)}/messages/labels`, {
            method: 'POST',
            body: {
              provider_message_id: message.providerMessageId,
              label: normalizedLabel,
              mode: normalizedMode,
            },
          }, account.id);
          updatedIds.push(message.id);
        } catch (error) {
          failedIds.push(message.id);
          console.error(error);
        }
      }
      if (normalizedMode !== 'clear' && normalizedLabel) {
        this.ensureCustomLabel(normalizedLabel, account.id);
      }
      if (!updatedIds.length) {
        this.notify('No messages were updated');
        return;
      }
      this.setState((prev) => {
        const nextEmails = prev.emails.map((message) => {
          if (!updatedIds.includes(message.id)) return message;
          return {
            ...message,
            ...this.normalizeLabelChange(message, normalizedLabel, normalizedMode),
          };
        });
        const selectedMessageCache = nextEmails.find((message) => message.id === prev.selectedId) || prev.selectedMessageCache || null;
        return { emails: nextEmails, selectedMessageCache };
      });
      const done = updatedIds.length;
      const all = validMessages.length;
      const actionName = normalizedMode === 'clear'
        ? 'Labels cleared'
        : `${normalizedLabel} label ${normalizedMode === 'add' ? 'added' : normalizedMode === 'remove' ? 'removed' : 'updated'}`;
      this.notify(done === all ? actionName : `${actionName} on ${done}/${all} message(s)`);
      if (failedIds.length) {
        this.notify(`Some labels failed to save (${failedIds.length} message${failedIds.length === 1 ? '' : 's'})`);
      }
    } catch (error) {
      this.notify(error instanceof Error ? error.message : 'Failed to update labels');
    }
  }

  async renameLabel(rawName) {
    const oldName = this.normalizeLabelName(rawName);
    if (!oldName) return;
    const name = this.normalizeLabelName(window.prompt(`Rename label`, oldName));
    if (!name || this.labelNamesEqual(name, oldName)) return;
    const account = this.activeAccount();
    if (!account || !account.id) {
      this.notify('Connect a Qynbox ID first');
      return;
    }
    const targetMessages = this.state.emails.filter((message) => this.messageLabelNames(message).some((item) => this.labelNamesEqual(item, oldName)));
    const updated = [];
    const failed = [];
    for (const message of targetMessages) {
      if (!message.providerMessageId) {
        failed.push(message.id);
        continue;
      }
      try {
        await this.emailRequest(`/v1/email/accounts/${encodeURIComponent(account.id)}/messages/labels`, {
          method: 'POST',
          body: { provider_message_id: message.providerMessageId, label: oldName, mode: 'remove' },
        }, account.id);
        await this.emailRequest(`/v1/email/accounts/${encodeURIComponent(account.id)}/messages/labels`, {
          method: 'POST',
          body: { provider_message_id: message.providerMessageId, label: name, mode: 'add' },
        }, account.id);
        updated.push(message.id);
      } catch (error) {
        failed.push(message.id);
      }
    }
    const baseLabels = this.normalizeCustomLabels(this.state.customLabels || []);
    const nextCustomLabels = this.normalizeCustomLabels(baseLabels.map((item) => (
      this.labelNamesEqual(item.name, oldName) ? name : item.name
    )));
    this.setState((prev) => {
      const updatedSet = new Set(updated);
      return {
        customLabels: nextCustomLabels,
        emails: prev.emails.map((message) => {
          if (!updatedSet.has(message.id)) return message;
          const removed = this.normalizeLabelChange(message, oldName, 'remove');
          return {
            ...message,
            ...this.normalizeLabelChange({ ...message, ...removed }, name, 'add'),
          };
        }),
        activeLabelFilter: this.labelNamesEqual(prev.activeLabelFilter || '', oldName) ? name : prev.activeLabelFilter,
      };
    });
    this.persistWorkspaceState({ customLabels: nextCustomLabels }, account.id);
    if (updated.length) {
      this.notify(`${oldName} renamed to ${name}`);
    }
    if (failed.length) {
      this.notify(`Some messages could not be updated for rename (${failed.length} message${failed.length === 1 ? '' : 's'})`);
    }
  }

  async deleteLabel(rawName) {
    const name = this.normalizeLabelName(rawName);
    if (!name) return;
    const account = this.activeAccount();
    if (!account || !account.id) {
      this.notify('Connect a Qynbox ID first');
      return;
    }
    const confirmed = window.confirm(`Delete label \"${name}\" from all matching emails?`);
    if (!confirmed) return;
    const targetMessages = this.state.emails.filter((message) => this.messageLabelNames(message).some((item) => this.labelNamesEqual(item, name)));
    const updated = [];
    const failed = [];
    for (const message of targetMessages) {
      if (!message.providerMessageId) {
        failed.push(message.id);
        continue;
      }
      try {
        await this.emailRequest(`/v1/email/accounts/${encodeURIComponent(account.id)}/messages/labels`, {
          method: 'POST',
          body: { provider_message_id: message.providerMessageId, label: name, mode: 'remove' },
        }, account.id);
        updated.push(message.id);
      } catch (error) {
        failed.push(message.id);
      }
    }
    const nextCustomLabels = this.normalizeCustomLabels(this.state.customLabels || []).filter((item) => !this.labelNamesEqual(item.name, name));
    this.setState((prev) => ({
      customLabels: nextCustomLabels,
      emails: prev.emails.map((message) => {
        if (!updated.includes(message.id)) return message;
        return { ...message, ...this.normalizeLabelChange(message, name, 'remove') };
      }),
      activeLabelFilter: this.labelNamesEqual(prev.activeLabelFilter || '', name) ? '' : prev.activeLabelFilter,
    }));
    this.persistWorkspaceState({ customLabels: nextCustomLabels }, account.id);
    this.notify(updated.length ? `${name} deleted from matching emails` : `No emails were using ${name}`);
    if (failed.length) {
      this.notify(`Some messages could not be updated for delete (${failed.length} message${failed.length === 1 ? '' : 's'})`);
    }
  }

  async doArchive() {
    const sel = this.state.emails.find((m) => m.id === this.state.selectedId) || null;
    await this.performMessageAction('archive', sel);
  }

  async doDelete() {
    const sel = this.state.emails.find((m) => m.id === this.state.selectedId) || null;
    await this.performMessageAction('delete', sel);
  }

  async doMarkImportant() {
    const sel = this.state.emails.find((m) => m.id === this.state.selectedId) || null;
    await this.performMessageAction('important', sel);
  }

  async sendMailCompose() {
    if (this.state.composeSending) return;
    if (!this.state.activeAccountId) {
      this.notify('Connect a Qynbox ID first');
      return;
    }
    const { recipients, invalid } = this.normalizeQynboxRecipients(this.state.cTo);
    if (invalid.length) {
      this.notify(`Invalid recipient(s): ${invalid.join(', ')}`);
      return;
    }
    if (!recipients.length) {
      this.notify('Add a recipient');
      return;
    }
    const rawBody = String(this.state.cBody || '').trim();
    const plainBody = this.plainTextFromRichText(rawBody);
    const safeBody = rawBody || plainBody || '(No content)';
    const subject = String(this.state.cSubject || '').trim() || '(No subject)';
    this.setState({ composeSending: true, composeDraftStatus: 'Sending...' });
    try {
      await this.emailRequest(`/v1/email/accounts/${encodeURIComponent(this.state.activeAccountId)}/messages/send`, {
        method: 'POST',
        body: {
          to: recipients,
          recipients,
          subject,
          body: safeBody,
          draft_id: this.state.composeDraftId || undefined,
        },
      }, this.state.activeAccountId);
      this.clearComposeAutosave();
      this.setState({ composeOpen: false, cTo: '', cSubject: '', cBody: '', composeDraftId: null, composeDraftDirty: false, composeDraftSaving: false, composeDraftStatus: '', composeX: null, composeY: null });
      this.notify('Message sent');
      await this.loadMailbox(this.state.activeAccountId, 'sent');
      this.setState({ activeFolder: 'sent' });
    } catch (error) {
      this.notify(error instanceof Error ? error.message : 'Message failed');
      this.setState({ composeDraftStatus: 'Send failed' });
    } finally {
      this.setState({ composeSending: false });
    }
  }

  async saveMailDraft(options = {}) {
    const switchToDrafts = options.switchToDrafts !== false;
    const shouldNotify = options.notify !== false;
    const closeCompose = options.closeCompose !== false;
    const autosave = options.autosave === true;
    if (autosave && this.state.composeDraftSaving) return;
    if (!this.state.activeAccountId) {
      this.notify('Connect a Qynbox ID first');
      return;
    }
    if (!this.composeHasMailDraftContent()) {
      this.clearComposeAutosave();
      return;
    }
    const activeAccountId = this.state.activeAccountId;
    const draftSignature = this.composeMailDraftSignature();
    this.clearComposeAutosave();
    if (autosave) {
      this.setState({ composeDraftSaving: true, composeDraftStatus: 'Saving...' });
    }
    try {
      const { recipients, invalid } = this.normalizeQynboxRecipients(this.state.cTo);
      if (invalid.length) {
        this.notify(`Invalid recipient(s): ${invalid.join(', ')}`);
        this.setState({ composeDraftSaving: false, composeDraftStatus: 'Draft failed' });
        return;
      }
      const data = await this.emailRequest(`/v1/email/accounts/${encodeURIComponent(activeAccountId)}/messages/draft`, {
        method: 'POST',
        body: {
          to: recipients,
          subject: this.state.cSubject.trim() || '(No subject)',
          body: this.state.cBody.trim(),
          draft_id: this.state.composeDraftId || undefined,
        },
      }, activeAccountId);
      const draftId = data?.draft_id || this.state.composeDraftId || null;
      const createdNewDraft = !this.state.composeDraftId;
      this.setState((prev) => {
        if (closeCompose) {
          return {
            composeOpen: false,
            cTo: '',
            cSubject: '',
            cBody: '',
            composeDraftId: null,
            composeDraftDirty: false,
            composeDraftSaving: false,
            composeDraftStatus: '',
            composeX: null,
            composeY: null,
          };
        }
        const stillSameDraft = this.composeMailDraftSignature(prev) === draftSignature;
        return {
          composeDraftId: draftId,
          composeDraftDirty: !stillSameDraft,
          composeDraftSaving: false,
          composeDraftStatus: stillSameDraft ? 'Draft saved' : 'Saving...',
        };
      }, () => {
        if (!closeCompose && this.state.composeDraftDirty && this.composeHasMailDraftContent() && this.state.composeOpen) {
          this.scheduleComposeAutosave();
        }
      });
      if (!switchToDrafts && createdNewDraft) {
        this.adjustFolderCounts({ [this.uiToBackendFolder('drafts')]: 1 });
      }
      if (shouldNotify) this.notify('Draft saved');
      if (switchToDrafts) {
        await this.loadMailbox(activeAccountId, 'drafts');
        this.setState({ activeFolder: 'drafts', selectedId: draftId || null });
      }
    } catch (error) {
      this.setState({ composeDraftSaving: false, composeDraftStatus: 'Draft failed' });
      this.notify(error instanceof Error ? error.message : 'Draft failed');
    }
  }


  async doConnect() {
    if (this.state.connectStep === 'connecting') return;
    const username = this.state.cEmail.trim().toLowerCase();
    const email = username.includes('@') ? username : `${username}@qynbox.com`;
    if (!username) {
      this.setState({ cErr: 'Enter your Qynbox ID' });
      return;
    }
    if (this.state.cPwd.length < 4) {
      this.setState({ cErr: 'Enter your password' });
      return;
    }
    if (this.isAccountConnected(email)) {
      this.setState({ cErr: 'This email is already connected' });
      return;
    }
    this.setState({ connectStep: 'connecting', cErr: '' });
    try {
      const data = await this.request(this.getEmailBase(), '/v1/qynbox/login', {
        method: 'POST',
        body: {
          username,
          password: this.state.cPwd,
        },
      });
      const newAccountId = data?.account_id;
      const newToken = data?.session_token || '';
      if (!newAccountId) throw new Error('Login response missing account id');
      const nextConnection = { id: newAccountId, email, token: newToken };
      this.saveConnections(this.readConnections().filter((item) => item && item.id !== newAccountId).concat([nextConnection]));
      localStorage.setItem('qynboxActiveAccountId', newAccountId);
      localStorage.setItem('qynboxActiveEmail', email);
      localStorage.setItem('qynboxActiveSessionToken', newToken);
      await this.refreshAccounts({ preferAccountId: newAccountId });
      this.setState({ connectStep: 'done', activeAccountId: newAccountId, cEmail: email });
      this.notify('Qynbox ID connected');
    } catch (error) {
      this.setState({ connectStep: 'form', cErr: error instanceof Error ? error.message : 'Could not connect Qynbox ID' });
    }
  }

  async saveSettings() {
    const account = this.activeAccount();
    if (!account || !account.id) {
      this.notify('Connect a Qynbox ID first');
      return;
    }
    const fullName = String(this.state.settingsFullName || '').trim();
    if (!fullName) {
      this.notify('Enter your full name');
      return;
    }
    this.setState({ settingsSaving: true });
    try {
      const data = await this.emailRequest(`/v1/email/accounts/${encodeURIComponent(account.id)}/settings`, {
        method: 'POST',
        body: {
          full_name: fullName,
          profile_image: String(this.state.settingsProfileImage || '').trim(),
          password: String(this.state.settingsPassword || '').trim() || undefined,
          timezone_name: String(this.state.settingsTimezone || '').trim() || this.browserTimezone(),
          theme: String(this.state.settingsTheme || 'system').trim(),
          notification_preference: String(this.state.settingsNotifications || 'all').trim(),
        },
      }, account.id);
      const row = data?.account;
      if (!row) {
        throw new Error('Settings response missing account');
      }
      const currentIndex = this.state.accounts.findIndex((item) => item.id === account.id);
      const updated = this.normalizeAccount(row, currentIndex >= 0 ? currentIndex : 0);
      this.setState((prev) => ({
        accounts: (prev.accounts || []).map((item, index) => item.id === updated.id
          ? { ...updated, grad: item.grad || updated.grad || this.accountPalette[index % this.accountPalette.length], token: item.token || '' }
          : item),
        settingsSaving: false,
        ...this.settingsStateFromAccount(updated),
      }));
      this.notify('Settings updated');
    } catch (error) {
      this.setState({ settingsSaving: false });
      this.notify(error instanceof Error ? error.message : 'Settings update failed');
    }
  }

  async runCommand() {
    const prompt = (this.state.cmd || '').trim();
    if (!prompt) {
      this.notify('Enter command first');
      return;
    }
    if (this.state.cmdBusy) return;
    this.setState({ cmdBusy: true });
    try {
      if (this.runLocalCommand(prompt)) {
        this.setState({ cmd: '' });
        return;
      }
      this.notify('Command not supported');
    } catch (error) {
      this.notify(error instanceof Error ? error.message : 'Command failed');
    } finally {
      this.setState({ cmdBusy: false });
    }
  }

  searchText(value) {
    return String(value || '').trim().toLowerCase();
  }

  normalizeLabelName(value) {
    return String(value || '').replace(/\s+/g, ' ').trim();
  }

  labelNamesEqual(left, right) {
    return this.normalizeLabelName(left).toLowerCase() === this.normalizeLabelName(right).toLowerCase();
  }

  normalizeLabelNames(items = []) {
    const seen = new Set();
    return (Array.isArray(items) ? items : [])
      .map((item) => this.normalizeLabelName(item))
      .filter((item) => {
        const key = item.toLowerCase();
        if (!item || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  }

  labelColorForName(name) {
    const normalized = this.normalizeLabelName(name);
    const preset = {
      work: '#2E8BFF',
      personal: '#FF8A4A',
      finance: '#06C6A9',
    };
    const key = normalized.toLowerCase();
    if (preset[key]) return preset[key];
    const palette = ['#2E8BFF', '#FF8A4A', '#06C6A9', '#8B5CF6', '#EC4899', '#F59E0B', '#14B8A6', '#EF4444'];
    const hash = key.split('').reduce((sum, char) => sum + char.charCodeAt(0), 0);
    return palette[hash % palette.length];
  }

  messageLabelNames(message) {
    const multi = Array.isArray(message?.labels) ? message.labels.map((item) => typeof item === 'string' ? item : item?.name) : [];
    const single = message?.label ? [message.label] : [];
    return this.normalizeLabelNames([...multi, ...single]);
  }

  normalizeCustomLabels(items = []) {
    return this.normalizeLabelNames((Array.isArray(items) ? items : []).map((item) => typeof item === 'string' ? item : item?.name))
      .map((name) => ({ name, color: this.labelColorForName(name) }));
  }

  ensureCustomLabel(name, accountId = this.state.activeAccountId) {
    const normalized = this.normalizeLabelName(name);
    if (!normalized) return this.state.customLabels || [];
    const existing = this.normalizeCustomLabels(this.state.customLabels || []);
    if (existing.some((item) => this.labelNamesEqual(item.name, normalized))) return existing;
    const customLabels = this.normalizeCustomLabels([...existing, normalized]);
    this.setState({ customLabels });
    this.persistWorkspaceState({ customLabels }, accountId);
    return customLabels;
  }

  createLabelPrompt(options = {}) {
    const raw = window.prompt(options.applyToSelected ? 'Create label and apply it to selection' : 'Create a label');
    const name = this.normalizeLabelName(raw);
    if (!name) return;
    this.ensureCustomLabel(name, this.state.activeAccountId);
    if (options.applyToSelected) {
      this.setState({ moreOpen: false });
      void this.performLabelAction(name, 'add');
      return;
    }
    this.setState({ tab: 'mail', activeLabelFilter: name, selectedId: null, selectedMessageCache: null });
    this.notify(`${name} label created`);
  }

  messageMatchesQuery(message, query) {
    const q = this.searchText(query);
    if (!q) return true;
    const haystack = [
      message.name,
      message.email,
      message.subject,
      message.snippet,
      message.bodyText,
      message.recipients,
      ...(Array.isArray(message.labels) ? message.labels.map((item) => item.name) : []),
    ].join(' ').toLowerCase();
    return haystack.includes(q);
  }

  eventMatchesQuery(event, query) {
    const q = this.searchText(query);
    if (!q) return true;
    const haystack = [
      event.title,
      event.sub,
      event.date,
      event.time,
    ].join(' ').toLowerCase();
    return haystack.includes(q);
  }

  highlightMatch(text, query) {
    const raw = String(text || '');
    const q = this.searchText(query);
    if (!q || !raw) return raw;
    const lower = raw.toLowerCase();
    const parts = [];
    let cursor = 0;
    let key = 0;
    while (cursor < raw.length) {
      const index = lower.indexOf(q, cursor);
      if (index === -1) {
        parts.push(raw.slice(cursor));
        break;
      }
      if (index > cursor) {
        parts.push(raw.slice(cursor, index));
      }
      parts.push(React.createElement('mark', {
        key: `hl-${key += 1}`,
        style: {
          background: 'rgba(255,210,74,.42)',
          color: '#0B1417',
          borderRadius: '4px',
          padding: '0 2px',
        },
      }, raw.slice(index, index + q.length)));
      cursor = index + q.length;
    }
    return React.createElement('span', null, ...parts);
  }

  svg(children, opts) {
    return React.createElement('svg', Object.assign({ width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }, opts || {}), children.map((c, i) => React.createElement(c[0], Object.assign({ key: i }, c[1]))));
  }
  iconMail() { return this.svg([['rect', { x: 2.5, y: 5, width: 19, height: 14, rx: 3 }], ['path', { d: 'M3 7l9 6 9-6' }]]); }
  iconCal() { return this.svg([['rect', { x: 3, y: 5, width: 18, height: 16, rx: 3 }], ['path', { d: 'M3 9h18M8 3v4M16 3v4' }]]); }
  iconTasks() { return this.svg([['path', { d: 'M9 6h11M9 12h11M9 18h11' }], ['path', { d: 'M4 6l1 1 1.5-2M4 12l1 1 1.5-2M4 18l1 1 1.5-2' }]]); }
  iconVoice() { return this.svg([['rect', { x: 9, y: 3, width: 6, height: 11, rx: 3 }], ['path', { d: 'M5 11a7 7 0 0014 0M12 18v3' }]]); }
  iconDashboard() { return this.svg([['rect', { x: 3, y: 3, width: 7, height: 7, rx: 1.5 }], ['rect', { x: 14, y: 3, width: 7, height: 4, rx: 1.5 }], ['rect', { x: 14, y: 10, width: 7, height: 11, rx: 1.5 }], ['rect', { x: 3, y: 13, width: 7, height: 8, rx: 1.5 }]]); }
  iconSettings() { return this.svg([['circle', { cx: 12, cy: 12, r: 3 }], ['path', { d: 'M19.4 15a1.6 1.6 0 0 0 .32 1.76l.05.05a2 2 0 1 1-2.83 2.83l-.05-.05a1.6 1.6 0 0 0-1.76-.32 1.6 1.6 0 0 0-.97 1.45V21a2 2 0 1 1-4 0v-.08a1.6 1.6 0 0 0-.96-1.45 1.6 1.6 0 0 0-1.77.32l-.05.05a2 2 0 1 1-2.83-2.83l.05-.05A1.6 1.6 0 0 0 4.6 15a1.6 1.6 0 0 0-1.45-.97H3a2 2 0 1 1 0-4h.08A1.6 1.6 0 0 0 4.53 9a1.6 1.6 0 0 0-.32-1.77l-.05-.05a2 2 0 1 1 2.83-2.83l.05.05A1.6 1.6 0 0 0 8.8 4.6h.08a1.6 1.6 0 0 0 .97-1.45V3a2 2 0 1 1 4 0v.08A1.6 1.6 0 0 0 14.82 4.53a1.6 1.6 0 0 0 1.77-.32l.05-.05a2 2 0 1 1 2.83 2.83l-.05.05A1.6 1.6 0 0 0 19.4 9c.63.24 1.08.84 1.08 1.53V11a2 2 0 1 1 0 4h-.08c-.69 0-1.29.44-1.53 1.08z' }]]); }
  iconInbox() { return this.svg([['path', { d: 'M22 12h-6l-2 3h-4l-2-3H2' }], ['path', { d: 'M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z' }]], { width: 17, height: 17 }); }
  iconStar() { return this.svg([['path', { d: 'M12 2l2.9 6.3 6.9.7-5.2 4.6 1.5 6.8L12 17.8 5.9 20.4l1.5-6.8L2.2 9l6.9-.7z' }]], { width: 17, height: 17 }); }
  iconClock() { return this.svg([['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M12 7v5l3 2' }]], { width: 17, height: 17 }); }
  iconSent() { return this.svg([['path', { d: 'M22 2L11 13M22 2l-7 20-4-9-9-4z' }]], { width: 17, height: 17 }); }
  iconDraft() { return this.svg([['path', { d: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z' }]], { width: 17, height: 17 }); }
  iconArchive() { return this.svg([['rect', { x: 3, y: 4, width: 18, height: 4, rx: 1 }], ['path', { d: 'M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4' }]], { width: 17, height: 17 }); }
  iconTrash() { return this.svg([['path', { d: 'M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1L5 6' }]], { width: 17, height: 17 }); }
  check() { return React.createElement('svg', { width: 11, height: 11, viewBox: '0 0 24 24', fill: 'none', stroke: '#fff', strokeWidth: 3.5, strokeLinecap: 'round', strokeLinejoin: 'round' }, React.createElement('path', { key: 0, d: 'M4 12l5 5L20 6' })); }
  eye(open) {
    return open
      ? this.svg([['path', { d: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z' }], ['circle', { cx: 12, cy: 12, r: 3 }]], { width: 18, height: 18 })
      : this.svg([['path', { d: 'M3 3l18 18' }], ['path', { d: 'M10.6 6.1A9.7 9.7 0 0 1 12 6c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6A17 17 0 0 0 2 13s3.5 7 10 7c1.5 0 2.9-.3 4.1-.8' }], ['path', { d: 'M9.5 9.6a3 3 0 0 0 4.2 4.2' }]], { width: 18, height: 18 });
  }

  makeWave(n, max) {
    const els = [];
    for (let i = 0; i < n; i++) {
      const h = Math.round(max * (0.3 + 0.7 * Math.abs(Math.sin(i * 1.7 + 0.6))));
      const d = (0.9 + (i % 5) * 0.12).toFixed(2);
      els.push(React.createElement('span', { key: i, style: { width: '3px', height: h + 'px', borderRadius: '99px', background: 'linear-gradient(#3FE7CB,#2E8BFF)', transformOrigin: 'center', animation: `qa-wave ${d}s ease-in-out infinite ${(i * 0.07).toFixed(2)}s` } }));
    }
    return React.createElement('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '3px', height: max + 'px' } }, els);
  }

  renderVals() {
    const tab = this.state.tab;
    const data = this.state.emails || [];
    const af = this.state.activeFolder || 'inbox';
    const folderLabels = { inbox: 'Inbox', important: 'Important', snoozed: 'Snoozed', sent: 'Sent', drafts: 'Drafts', archive: 'Archive', trash: 'Trash' };
    const folderCounts = this.state.folderCounts || {};
    const activeAccount = this.activeAccount();
    const hasActiveAccount = !!(activeAccount && activeAccount.id);
    const selDefault = {
      id: null,
      name: 'No message',
      initials: 'NA',
      color: '#8A99A0',
      email: '',
      recipients: '',
      subject: '',
      snippet: '',
      bodyText: '',
      time: '',
      unread: false,
      star: false,
      folder: '',
      labels: [],
      body: ['No messages loaded for this folder.'],
      replies: [],
    };
    const isStar = (e) => !!e.star;
    const searchQuery = String(this.state.searchQuery || '').trim();
    const searchMode = false;
    const searchTerm = searchQuery;
    const hasSearch = !!searchTerm;
    const activeLabelFilter = this.normalizeLabelName(this.state.activeLabelFilter);
    const labelSearchQuery = String(this.state.labelSearchQuery || '');
    const searchLabelText = this.normalizeLabelName(labelSearchQuery);
    const messageHasLabel = (message, labelName) => this.messageLabelNames(message).some((item) => this.labelNamesEqual(item, labelName));
    let pool = data.slice();
    if (af === 'important') pool = pool.filter((e) => isStar(e));
    if (tab === 'mail' && activeLabelFilter) pool = pool.filter((e) => messageHasLabel(e, activeLabelFilter));
    if (tab === 'mail' && hasSearch) pool = pool.filter((e) => this.messageMatchesQuery(e, searchTerm));
    const selectedMessageIds = this.selectedMessageIds();
    const emails = pool.map((e) => ({
      ...e,
      nameMarkup: this.highlightMatch(e.name, searchTerm),
      subjectMarkup: this.highlightMatch(e.subject, searchTerm),
      snippetMarkup: this.highlightMatch(e.snippet, searchTerm),
      sel: e.id === this.state.selectedId,
      selected: selectedMessageIds.includes(e.id),
      bg: e.id === this.state.selectedId ? 'rgba(46,139,255,.09)' : 'transparent',
      accent: e.id === this.state.selectedId ? 'inset 3px 0 0 #2E8BFF' : 'none',
      weight: e.unread ? 700 : 600,
      subWeight: e.unread ? 600 : 400,
      selectedState: selectedMessageIds.includes(e.id),
      select: () => {
        this.setState((prev) => ({
          selectedId: e.id,
          selectedIds: this.normalizeMessageIds([e.id, ...(prev.selectedIds || [])]),
          selectedMessageCache: e,
        }));
        if (this.isGoogleAccount()) {
          void this.loadGoogleMessageDetail(e.id);
        } else if (e.unread) {
          void this.markMessageRead(e);
        }
        if (af === 'drafts' && e.folder === 'draft') {
        this.setState({
          composeOpen: true,
          composeDraftId: e.providerMessageId || null,
          composeSending: false,
          composeDraftDirty: false,
            composeDraftSaving: false,
            composeDraftStatus: '',
            composeX: null,
            composeY: null,
            cTo: e.recipients || '',
            cSubject: e.subject || '',
            cBody: e.bodyText || e.snippet || '',
          });
        }
      },
      toggleSelection: (ev) => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        this.toggleMessageSelection(e.id);
      }
    }));
    const bulkMessageIds = this.labelActionTargetIds(selectedMessageIds);
    const selectedForLabelOps = pool.filter((message) => bulkMessageIds.includes(message.id));
    const selectedMessage = pool.find((e) => e.id === this.state.selectedId) || null;
    const detailMessage = selectedMessage || this.state.selectedMessageCache || null;
    const selectedLabels = detailMessage
      ? (detailMessage.labels || []).map((item) => {
        if (!item || typeof item !== 'object') return item;
        const name = item.name || '';
        if (!name) return item;
        return {
          ...item,
          remove: () => {
            if (!detailMessage || !detailMessage.id) return;
            this.setState({ moreOpen: false });
            void this.performLabelAction(name, 'remove', [detailMessage.id]);
          },
        };
      })
      : [];
    const hasSelection = !!detailMessage;
    const sourceFolder = hasSelection ? String(detailMessage.folder || '').toLowerCase() : '';
    const isDraftMail = sourceFolder === 'draft';
    const isTrashMail = sourceFolder === 'deleted';
    const isArchiveMail = sourceFolder === 'archive';
    const isSnoozedMail = sourceFolder === 'snoozed';
    const isSentMail = sourceFolder === 'sent';
    const isReadonlyMailbox = this.isGoogleAccount();
    const mailCalendarEvent = detailMessage ? this.calendarEventFromMessage(detailMessage) : null;
    const calendarAlreadyLinked = detailMessage ? this.isCalendarEventLinked(detailMessage.id) : false;
    const linkedTask = detailMessage ? this.linkedTaskForMessage(detailMessage.id) : null;
    const manualCalendarSourceMessage = pool.find((e) => e.id === this.state.manualCalendarSourceId)
      || (detailMessage && detailMessage.id === this.state.manualCalendarSourceId ? detailMessage : null);
    const showStandardMailMenu = hasSelection && !isDraftMail && !isTrashMail && !isArchiveMail && !isSnoozedMail && !isSentMail && !isReadonlyMailbox;
    const showManualCalendarAction = hasSelection && !mailCalendarEvent && !isDraftMail && !isTrashMail;
    const canReply = hasSelection && !isDraftMail && !isTrashMail && !isReadonlyMailbox;
    const canForward = hasSelection && !isDraftMail && !isTrashMail && !isReadonlyMailbox;
    const canToggleImportant = hasSelection && !isDraftMail && !isTrashMail && !isReadonlyMailbox;
    const sel = detailMessage ? { ...detailMessage, labels: selectedLabels } : selDefault;
    const hasEmails = pool.length > 0;
    const replyChips = (canReply && sel.replies ? sel.replies : []).map((text) => ({
      text,
      onClick: () => {
        this.setState({ replyText: text });
        const el = document.getElementById('qa-reply-input');
        if (el) el.focus();
      }
    }));
    this.ensureCalendarAlertLoop();

    const mk = (key, label, icon) => ({
      key,
      label,
      icon,
      active: tab === key,
      bg: tab === key ? 'linear-gradient(135deg,#0BBF9E,#2E8BFF)' : 'transparent',
      col: tab === key ? '#fff' : '#8FA6AE',
      labelCol: tab === key ? '#EAF6F4' : '#6E8A92',
      shadow: tab === key ? '0 10px 22px -8px rgba(11,191,158,.85)' : 'none',
      onClick: () => this.setState({ tab: key })
    });
    const modules = [mk('mail', 'Mail', this.iconMail()), mk('calendar', 'Calendar', this.iconCal()), mk('tasks', 'Tasks', this.iconTasks()), mk('voice', 'Dashboard', this.iconDashboard()), mk('settings', 'Settings', this.iconSettings())];

    const fdata = [
      { key: 'inbox', name: 'Inbox', icon: this.iconInbox(), count: folderCounts[this.uiToBackendFolder('inbox')] },
      { key: 'important', name: 'Important', icon: this.iconStar() },
      { key: 'snoozed', name: 'Snoozed', icon: this.iconClock() },
      { key: 'sent', name: 'Sent', icon: this.iconSent() },
      { key: 'drafts', name: 'Drafts', icon: this.iconDraft(), count: folderCounts[this.uiToBackendFolder('drafts')] },
      { key: 'archive', name: 'Archive', icon: this.iconArchive() },
      { key: 'trash', name: 'Trash', icon: this.iconTrash(), count: folderCounts[this.uiToBackendFolder('trash')] }
    ];
    const folders = fdata.map((f) => {
      const active = f.key === af;
      return {
        ...f,
        count: f.count ? String(f.count) : null,
        onClick: () => this.switchFolder(f.key),
        bg: active ? 'rgba(46,139,255,.1)' : 'transparent',
        col: active ? '#1F5FBF' : '#3C4850',
        weight: active ? 600 : 500,
        iconCol: active ? '#2E8BFF' : '#8A99A0',
        badgeBg: active ? '#2E8BFF' : 'rgba(11,20,23,.08)',
        badgeCol: active ? '#fff' : '#7A858C'
      };
    });
    const rawLabelNames = this.normalizeLabelNames([
      ...(this.state.customLabels || []).map((item) => item?.name || item),
      ...data.flatMap((message) => this.messageLabelNames(message)),
    ]);
    const labelNames = rawLabelNames.filter((name) => {
      if (!searchLabelText) return true;
      return name.toLowerCase().includes(searchLabelText.toLowerCase());
    });
    const labels = labelNames.map((name) => {
      const active = this.labelNamesEqual(name, activeLabelFilter);
      const count = data.filter((message) => messageHasLabel(message, name)).length;
      const color = this.labelColorForName(name);
      return {
        name,
        color,
        colorLight: `${color}1A`,
        count: count ? String(count) : '',
        bg: active ? 'rgba(46,139,255,.1)' : 'transparent',
        col: active ? '#1F5FBF' : '#3C4850',
        weight: active ? 700 : 500,
        badgeBg: active ? '#2E8BFF' : 'rgba(11,20,23,.08)',
        badgeCol: active ? '#fff' : '#7A858C',
        onClick: () => this.setState({
          tab: 'mail',
          activeLabelFilter: active ? '' : name,
          selectedId: this.state.selectedId,
          selectedMessageCache: null,
          moreOpen: false,
          replyText: '',
        }),
        onRename: (ev) => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          void this.renameLabel(name);
        },
        onDelete: (ev) => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          void this.deleteLabel(name);
        },
      };
    });
    const labelMenuItems = labelNames.map((name) => {
      const selected = !!selectedForLabelOps.length && selectedForLabelOps.every((message) => messageHasLabel(message, name));
      const mixed = !!selectedForLabelOps.length && selectedForLabelOps.some((message) => messageHasLabel(message, name)) && !selectedForLabelOps.every((message) => messageHasLabel(message, name));
      const mode = selected ? 'remove' : 'add';
      const effectiveMode = mixed ? 'add' : mode;
      const statusLabel = selected ? 'Applied' : (mixed ? 'Partial' : 'Apply');
      const statusColor = mixed ? '#C2410C' : (selected ? '#0B7A66' : '#7A858C');
      return {
        name,
        color: this.labelColorForName(name),
        selected,
        mixed,
        mode: effectiveMode,
        modeLabel: effectiveMode === 'remove' ? 'Remove' : 'Add',
        stateLabel: statusLabel,
        stateColor: statusColor,
        onClick: () => {
          if (!selectedForLabelOps.length) return;
          this.setState({ moreOpen: false });
          void this.performLabelAction(name, effectiveMode, bulkMessageIds);
        },
      };
    });

    const now = new Date();
    const todayKey = this.calendarDateKey(now);
    const focusedDateKey = this.normalizeCalendarDate(this.state.calendarFocusDate) || todayKey;
    const focusedDate = new Date(`${focusedDateKey}T00:00:00`);
    const mergedCalendarEvents = (this.state.linkedCalendarEvents || [])
      .filter(Boolean)
      .filter((event, index, arr) => arr.findIndex((item) => item.id === event.id) === index)
      .map((event) => ({
        ...event,
        date: this.normalizeCalendarDate(event.date) || todayKey,
        time: event.time || 'All day',
      }))
      .sort((a, b) => {
        const left = Number(a.startsAtMs || 0);
        const right = Number(b.startsAtMs || 0);
        if (left !== right) return left - right;
        return String(a.title || '').localeCompare(String(b.title || ''));
      });
    const searchedCalendarEvents = hasSearch && tab === 'calendar'
      ? mergedCalendarEvents.filter((event) => this.eventMatchesQuery(event, searchTerm))
      : mergedCalendarEvents;
    const calendarEventDetail = mergedCalendarEvents.find((event) => event.id === this.state.calendarEventDetailId) || null;
    const eventsByDate = searchedCalendarEvents.reduce((acc, event) => {
      const key = event.date;
      if (!acc[key]) acc[key] = [];
      acc[key].push(event);
      return acc;
    }, {});
    const weekStart = this.calendarStartOfWeek(focusedDate);
    const weekEnd = this.calendarEndOfWeek(focusedDate);
    const weekStartKey = this.calendarDateKey(weekStart);
    const weekEndKey = this.calendarDateKey(weekEnd);
    const week = Array.from({ length: 7 }, (_, offset) => {
      const date = new Date(weekStart);
      date.setDate(weekStart.getDate() + offset);
      const dateKey = this.calendarDateKey(date);
      const on = dateKey === focusedDateKey;
      return {
        dow: date.toLocaleDateString(undefined, { weekday: 'short' }),
        num: date.getDate(),
        bg: on ? 'linear-gradient(135deg,rgba(11,191,158,.14),rgba(46,139,255,.12))' : 'transparent',
        border: on ? 'rgba(46,139,255,.3)' : 'rgba(11,20,23,.07)',
        dowCol: on ? '#0B7A66' : '#9AA4AB',
        numCol: on ? '#0B1417' : '#5A666E',
        open: () => this.setState({ calendarFocusDate: dateKey }),
      };
    });
    const focusMonthStart = new Date(focusedDate.getFullYear(), focusedDate.getMonth(), 1);
    const monthGridStart = this.calendarStartOfWeek(focusMonthStart);
    const monthCells = Array.from({ length: 42 }, (_, offset) => {
      const date = new Date(monthGridStart);
      date.setDate(monthGridStart.getDate() + offset);
      const dateKey = this.calendarDateKey(date);
      const dateEvents = eventsByDate[dateKey] || [];
      const inCurrentMonth = date.getMonth() === focusedDate.getMonth();
      const isToday = dateKey === todayKey;
      const isFocused = dateKey === focusedDateKey;
      return {
        num: date.getDate(),
        dateKey,
        dim: !inCurrentMonth,
        today: isToday,
        focused: isFocused,
        dot: dateEvents.length > 0,
        previews: dateEvents.slice(0, 2).map((event) => ({
          id: event.id,
          title: event.title || 'Event',
          bg: event.bg || 'rgba(46,139,255,.12)',
          color: event.color || '#1F5FBF',
          open: (ev) => {
            if (ev && ev.stopPropagation) ev.stopPropagation();
            this.setState({ calendarEventDetailId: event.id, calendarEventEditorOpen: false });
          },
        })),
        more: dateEvents.length > 2,
        moreCount: Math.max(0, dateEvents.length - 2),
      };
    });
    const monthGrid = monthCells.map((c) => ({
      num: c.num,
      col: c.today ? '#fff' : c.dim ? '#C2C9CE' : '#2A363D',
      bg: c.today
        ? 'linear-gradient(135deg,#0BBF9E,#2E8BFF)'
        : c.focused
          ? 'rgba(46,139,255,.08)'
          : 'transparent',
      weight: c.today || c.focused ? '700' : '500',
      shadow: c.today ? '0 8px 18px -8px rgba(46,139,255,.8)' : 'none',
      dot: !!c.dot,
      previews: c.previews,
      more: c.more,
      moreCount: c.moreCount,
      open: () => this.setState({ calView: 'day', calendarFocusDate: c.dateKey }),
    }));
    const miniMonthHeading = focusedDate.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    const miniMonthValue = String(focusedDate.getMonth());
    const miniYearValue = String(focusedDate.getFullYear());
    const miniMonthOptions = Array.from({ length: 12 }, (_, monthIndex) => ({
      value: String(monthIndex),
      label: new Date(2026, monthIndex, 1).toLocaleDateString(undefined, { month: 'long' }),
    }));
    const miniYearOptions = Array.from({ length: 7 }, (_, offset) => {
      const year = focusedDate.getFullYear() - 3 + offset;
      return { value: String(year), label: String(year) };
    });
    const miniMonthGrid = monthCells.map((c) => ({
      num: c.num,
      col: c.today ? '#fff' : c.dim ? '#C2C9CE' : '#2A363D',
      bg: c.today
        ? 'linear-gradient(135deg,#06C6A9,#2E8BFF)'
        : c.focused
          ? 'rgba(46,139,255,.12)'
          : 'transparent',
      border: c.focused && !c.today ? 'rgba(46,139,255,.22)' : 'transparent',
      weight: c.today || c.focused ? '700' : '500',
      dot: !!c.dot,
      dotColor: c.today ? '#fff' : '#2E8BFF',
      open: () => this.setState({ calendarFocusDate: c.dateKey }),
    }));
    const agendaEvents = searchedCalendarEvents.filter((event) => {
      if (this.state.calView === 'day') return event.date === focusedDateKey;
      if (this.state.calView === 'week') return event.date === focusedDateKey;
      return false;
    });
    const agenda = agendaEvents.length
      ? agendaEvents.map((event) => ({
          id: event.id,
          time: event.time || 'All day',
          has: true,
          title: event.title,
          titleMarkup: this.highlightMatch(event.title, searchTerm),
          sub: this.state.calView === 'week'
            ? (event.sub || '')
            : (event.sub || this.calendarDateLabel(event.date, { weekday: true, month: 'short', day: 'numeric' })),
          subMarkup: this.highlightMatch(this.state.calView === 'week'
            ? (event.sub || '')
            : (event.sub || this.calendarDateLabel(event.date, { weekday: true, month: 'short', day: 'numeric' })), searchTerm),
          color: event.color || '#2E8BFF',
          bg: event.bg || 'rgba(46,139,255,.1)',
          open: () => this.setState({ calendarEventDetailId: event.id, calendarEventEditorOpen: false }),
          cursor: 'pointer',
        }))
      : [{
          time: this.state.calView === 'day' ? 'Today' : 'This week',
          has: true,
          title: hasSearch ? 'No search results' : 'No events yet',
          sub: this.state.calView === 'day'
            ? (hasSearch ? `No events matched "${searchTerm}".` : 'This day has no linked events.')
            : (hasSearch ? `No events matched "${searchTerm}".` : 'This week has no linked events.'),
          color: '#9AA4AB',
          bg: 'rgba(11,20,23,.04)',
          open: () => {},
          cursor: 'default',
        }];

    const tf = this.state.taskFilter;
    const todayTaskKey = todayKey;
    const baseTasks = (this.state.taskItems || []).map((task) => this.normalizeTaskItem(task)).filter((task) => task.title);
    const searchedTasks = (tab === 'tasks' && hasSearch)
      ? baseTasks.filter((task) => [task.title, task.description, task.priority, task.status, task.dueDate, task.dueTime].join(' ').toLowerCase().includes(searchTerm.toLowerCase()))
      : baseTasks;
    const enrichedTasks = searchedTasks.map((task) => {
      const done = task.status === 'Completed';
      const dueDateDisplay = task.dueDate ? this.calendarDateLabel(task.dueDate, { month: 'short', day: 'numeric' }) : 'No due date';
      const dueTimeDisplay = task.dueTime || 'Any time';
      const dueTs = this.taskDueTimestamp(task);
      const isOverdue = !done && dueTs > 0 && dueTs < Date.now();
      const isDueToday = !done && task.dueDate === todayTaskKey;
      const linkedMessage = task.sourceMessageId ? this.state.calendarSourceMessages[String(task.sourceMessageId)] : null;
      const meta = [task.status, task.priority, dueDateDisplay, dueTimeDisplay, linkedMessage ? `Mail · ${linkedMessage.subject || linkedMessage.name || 'Linked message'}` : ''].filter(Boolean).join(' · ');
      return {
        ...task,
        t: task.title,
        meta,
        pri: task.priority,
        done,
        isOverdue,
        isDueToday,
        titleMarkup: this.highlightMatch(task.title, searchTerm),
        metaMarkup: this.highlightMatch(meta, searchTerm),
        toggle: () => {
          this.updateTaskStatus(task.id, done ? 'Pending' : 'Completed');
          this.notify(done ? 'Task reopened' : 'Task completed');
        },
        edit: () => this.openTaskComposer(linkedMessage || null, task),
        remove: () => this.deleteTask(task.id),
        check: done ? this.check() : '',
        boxBorder: done ? '#06C6A9' : 'rgba(11,20,23,.2)',
        boxBg: done ? '#06C6A9' : 'transparent',
        titleCol: done ? '#9AA4AB' : '#0B1417',
        deco: done ? 'line-through' : 'none',
        priCol: task.priority === 'Urgent' || task.priority === 'High' ? '#C2410C' : task.priority === 'Medium' ? '#1F5FBF' : '#0B7A66',
        priBg: task.priority === 'Urgent' || task.priority === 'High' ? 'rgba(255,138,74,.16)' : task.priority === 'Medium' ? 'rgba(46,139,255,.12)' : 'rgba(6,198,158,.12)'
      };
    });
    const bucketedTasks = {
      Pending: enrichedTasks.filter((task) => !task.done && !task.isOverdue && !task.isDueToday),
      'Due today': enrichedTasks.filter((task) => task.isDueToday),
      Overdue: enrichedTasks.filter((task) => task.isOverdue),
      Completed: enrichedTasks.filter((task) => task.done),
    };
    let taskCols = [
      { name: 'Pending', accent: '#2E8BFF', items: bucketedTasks.Pending },
      { name: 'Due today', accent: '#FF8A4A', items: bucketedTasks['Due today'] },
      { name: 'Overdue', accent: '#C2410C', items: bucketedTasks.Overdue },
      { name: 'Completed', accent: '#06C6A9', items: bucketedTasks.Completed },
    ].map((col) => ({ ...col, n: col.items.length }));
    const colKeyByFilter = { pending: 'Pending', today: 'Due today', overdue: 'Overdue', completed: 'Completed' };
    if (tf !== 'all') taskCols = taskCols.filter((c) => c.name === colKeyByFilter[tf]);
    if (tab === 'tasks' && hasSearch) {
      taskCols = taskCols
        .filter((col) => col.items.length > 0)
        .map((col) => ({ ...col, n: col.items.length }));
    }
    const tfData = [
      ['all', 'All tasks', enrichedTasks.length],
      ['pending', 'Pending', bucketedTasks.Pending.length],
      ['today', 'Due today', bucketedTasks['Due today'].length],
      ['overdue', 'Overdue', bucketedTasks.Overdue.length],
      ['completed', 'Completed', bucketedTasks.Completed.length]
    ];
    const taskFilters = tfData.map(([key, name, count]) => {
      const active = key === tf;
      return {
        key,
        name,
        count,
        onClick: () => this.setState({ taskFilter: key }),
        bg: active ? 'rgba(46,139,255,.1)' : 'transparent',
        col: active ? '#1F5FBF' : '#3C4850',
        weight: active ? 600 : 500,
        countCol: active ? '#1F5FBF' : '#9AA4AB'
      };
    });
    const tasksHeading = ({ all: 'All tasks', pending: 'Pending tasks', today: 'Due today', overdue: 'Overdue tasks', completed: 'Completed tasks' })[tf] || 'All tasks';

    const recent = data.slice(0, 4).map((item) => ({
      title: item.subject || item.name || 'Message',
      time: item.time || '',
    }));
    const suggestions = ['Clear my afternoon', 'Draft a reply to Aria', "What's on my calendar today?", 'Snooze every newsletter'];
    const calendarSidebarCalendars = [
      { name: 'Work', color: '#2E8BFF' },
      { name: 'Personal', color: '#FF8A4A' },
      { name: 'Focus', color: '#06C6A9' },
    ];
    const pendingTaskCount = baseTasks.filter((task) => !['Completed', 'Cancelled'].includes(task.status)).length;
    const overdueTaskCount = baseTasks.filter((task) => task.status !== 'Completed' && this.taskDueTimestamp(task) > 0 && this.taskDueTimestamp(task) < Date.now()).length;
    const todayEvents = mergedCalendarEvents.filter((event) => event.date === todayKey);
    const upcomingEvents = mergedCalendarEvents.filter((event) => event.startsAtMs >= Date.now()).slice(0, 4);
    const inboxUnreadCount = data.filter((item) => item.unread && String(item.folder || '').toLowerCase() === 'inbox').length;
    const importantCount = data.filter((item) => !!item.star && String(item.folder || '').toLowerCase() !== 'deleted').length;
    const draftMailCount = data.filter((item) => String(item.folder || '').toLowerCase() === 'draft').length;
    const dashboardStats = [
      { label: 'Unread', value: String(inboxUnreadCount), sub: 'Inbox items waiting', accent: '#2E8BFF' },
      { label: 'Today events', value: String(todayEvents.length), sub: 'Calendar blocks today', accent: '#06C6A9' },
      { label: 'Pending tasks', value: String(pendingTaskCount), sub: 'Open work items', accent: '#FF8A4A' },
      { label: 'Overdue', value: String(overdueTaskCount), sub: 'Need attention now', accent: '#C2410C' },
    ];

    const titles = { mail: 'Mail', calendar: 'Calendar', tasks: 'Tasks', voice: 'Dashboard', settings: 'Settings' };
    const composeCfg = ({
      mail: { title: 'New message', f1: 'To', f1ph: 'name@qynbox.com', f2: true, f2label: 'Subject', f2ph: 'Subject', bodyph: 'Write your message...', cta: 'Send', success: 'Message sent', needAt: true },
      calendar: { title: 'New event', f1: 'Title', f1ph: 'Event title', f2: true, f2label: 'When', f2ph: '', bodyph: 'Add notes...', cta: 'Create event', success: 'Event added to your calendar', needAt: false },
      tasks: { title: 'New task', f1: 'Task', f1ph: 'What needs doing?', f2: false, f2label: '', f2ph: '', bodyph: 'Add notes...', cta: 'Add task', success: 'Task added', needAt: false },
      voice: { title: 'New message', f1: 'To', f1ph: 'name@qynbox.com', f2: true, f2label: 'Subject', f2ph: 'Subject', bodyph: 'Write your message...', cta: 'Send', success: 'Message sent', needAt: true }
    })[tab] || {};
    const listHeaderChip = ({
      inbox: inboxUnreadCount ? `${inboxUnreadCount} unread` : 'All caught up',
      important: importantCount ? `${importantCount} starred` : 'No stars yet',
      snoozed: 'Returns later',
      sent: `${pool.length} sent`,
      drafts: draftMailCount ? `${draftMailCount} saved` : 'No drafts',
      archive: `${pool.length} archived`,
      trash: `${pool.length} in trash`,
    })[af] || 'Qynbox';
    const settingsThemeOptions = [
      { value: 'system', label: 'System' },
      { value: 'light', label: 'Light' },
      { value: 'dark', label: 'Dark' },
    ];
    const settingsNotificationOptions = [
      { value: 'all', label: 'All activity' },
      { value: 'important', label: 'Important only' },
      { value: 'none', label: 'Do not disturb' },
    ];
    const composeWidth = Math.min(1060, Math.max(860, window.innerWidth - 48));
    const composeHeight = Math.min(840, Math.max(640, window.innerHeight - 56));
    const composeLeft = this.state.composeX == null ? Math.max(20, Math.round((window.innerWidth - composeWidth) / 2)) : this.state.composeX;
    const composeTop = this.state.composeY == null ? Math.max(20, Math.round((window.innerHeight - composeHeight) / 2)) : this.state.composeY;
    const composeModalStyle = `position:fixed;left:${composeLeft}px;top:${composeTop}px;width:${composeWidth}px;max-width:calc(100vw - 40px);height:${composeHeight}px;max-height:calc(100vh - 40px);min-width:720px;min-height:500px;background:#fff;border:1px solid rgba(255,255,255,.9);border-radius:20px;box-shadow:0 50px 120px -40px rgba(8,40,55,.7);overflow:hidden;animation:qa-modalin .4s cubic-bezier(.2,.7,.2,1) both;display:flex;flex-direction:column;resize:both;`;
    const composeToolbarButtonStyle = 'width:34px;height:34px;border-radius:10px;display:flex;align-items:center;justify-content:center;color:#F4F7FA;font-family:\'Space Grotesk\',sans-serif;font-size:17px;font-weight:700;cursor:pointer;';
    const settingsThemeLabel = (settingsThemeOptions.find((item) => item.value === this.state.settingsTheme) || settingsThemeOptions[0]).label;
    const settingsNotificationLabel = (settingsNotificationOptions.find((item) => item.value === this.state.settingsNotifications) || settingsNotificationOptions[0]).label;
    const activeAccountName = activeAccount ? String(activeAccount.name || '').trim() || 'Qynbox user' : 'No account connected';
    const activeAccountEmail = activeAccount ? String(activeAccount.email || '').trim() : '';
    const activeAccountInitial = (activeAccountName[0] || '?').toUpperCase();
    const settingsHasProfileImage = !!String(this.state.settingsProfileImage || '').trim();
    const settingsPreviewName = String(this.state.settingsFullName || '').trim() || activeAccountName;

    return {
      modules,
      folders,
      labels,
      labelMenuItems,
      af,
      emails,
      sel,
      week,
      agenda,
      taskCols,
      recent,
      dashboardStats,
      todayEvents: todayEvents.map((event) => ({ title: event.title, meta: `${event.time || 'All day'}${event.location ? ` · ${event.location}` : ''}` })),
      upcomingEvents: upcomingEvents.map((event) => ({ title: event.title, meta: `${this.calendarDateLabel(event.date, { month: 'short', day: 'numeric' })} · ${event.time || 'All day'}` })),
      pendingTasksPreview: baseTasks.filter((task) => !['Completed', 'Cancelled'].includes(task.status)).slice(0, 4).map((task) => ({ title: task.title, meta: `${task.priority} · ${task.status}${task.dueDate ? ` · ${this.calendarDateLabel(task.dueDate, { month: 'short', day: 'numeric' })}` : ''}` })),
      suggestions,
      listHeaderChip,
      calendarEventDetailOpen: !!calendarEventDetail,
      calendarEventDetailTitle: calendarEventDetail ? (calendarEventDetail.title || 'Untitled event') : '',
      calendarEventDetailDate: calendarEventDetail ? this.calendarDateLabel(calendarEventDetail.date, { weekday: true, month: 'long', day: 'numeric', year: 'numeric' }) : '',
      calendarEventDetailTime: calendarEventDetail ? (calendarEventDetail.time || 'All day') : '',
      calendarEventDetailSub: calendarEventDetail ? (calendarEventDetail.sub || 'No details added yet.') : '',
      calendarEventEditorOpen: this.state.calendarEventEditorOpen,
      calendarEventEditTitle: this.state.calendarEventEditTitle,
      calendarEventEditDate: this.state.calendarEventEditDate,
      calendarEventEditTime: this.state.calendarEventEditTime,
      calendarEventEditNotes: this.state.calendarEventEditNotes,
      calendarEventEditErr: this.state.calendarEventEditErr,
      isMail: tab === 'mail',
      isCalendar: tab === 'calendar',
      isTasks: tab === 'tasks',
      isVoice: tab === 'voice',
      isSettings: tab === 'settings',
      title: titles[tab],
      listening: this.state.listening,
      notListening: !this.state.listening,
      toggleListen: () => this.setState((s) => ({ listening: !s.listening })),
      cmd: this.state.cmd,
      searchQuery: this.state.searchQuery,
      onSearch: (e) => this.setState({ searchQuery: e.target.value }),
      onSearchKeyDown: (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (tab === 'mail' && emails[0]) {
            emails[0].select();
            return;
          }
          if (tab === 'calendar' && searchedCalendarEvents[0]) {
            this.setState({
              calendarFocusDate: searchedCalendarEvents[0].date,
              calendarEventDetailId: searchedCalendarEvents[0].id,
            });
          }
        }
      },
      onCmd: (e) => this.setState({ cmd: e.target.value }),
      onCmdKeyDown: (e) => {
        if (e.key === 'Enter' || e.keyCode === 13) {
          e.preventDefault();
          if (this.state.cmdBusy) return;
          void this.runCommand();
        }
      },
      runCommandClick: () => {
        if (this.state.cmdBusy) return;
        void this.runCommand();
      },
      openCompose: () => this.setState({
        composeOpen: true,
        composeDraftId: null,
        composeSending: false,
        composeDraftDirty: false,
        composeDraftSaving: false,
        composeDraftStatus: '',
        composeX: null,
        composeY: null,
        cTo: '',
        cSubject: '',
        cBody: '',
        composeCalendarDate: '',
        composeCalendarTime: '',
        composeCalendarEndDate: '',
        composeCalendarEndTime: '',
        composeCalendarLocation: '',
        composeCalendarAttendees: '',
        composeCalendarReminder: '15',
        taskPriority: 'Medium',
        taskDueDate: '',
        taskDueTime: '',
        taskStatus: 'Pending',
        taskReminder: '30',
        taskSourceMessageId: '',
        taskEditId: null,
      }),
      closeCompose: () => {
        const hasDraftContent = [this.state.cTo, this.state.cSubject, this.state.cBody].some((value) => String(value || '').trim().length > 0);
        if ((this.state.tab === 'mail' || this.state.tab === 'voice') && hasDraftContent) {
          void this.saveMailDraft({ switchToDrafts: false, notify: true });
          return;
        }
        this.clearComposeAutosave();
        this.setState({ composeOpen: false, composeSending: false, composeDraftDirty: false, composeDraftSaving: false, composeDraftStatus: '', composeX: null, composeY: null });
      },
      composeOpen: this.state.composeOpen,
      composeModalStyle,
      composeToolbarButtonStyle,
      composeTitle: composeCfg.title,
      composeF1Label: composeCfg.f1,
      composeF1Ph: composeCfg.f1ph,
      composeF2Show: !!composeCfg.f2,
      composeF2Label: composeCfg.f2label,
      composeF2Ph: composeCfg.f2ph,
      composeBodyPh: composeCfg.bodyph,
      composeCta: composeCfg.cta,
      composeSending: this.state.composeSending,
      composeHasDraft: tab === 'mail' || tab === 'voice',
      composeDraftHint: this.composeSupportsDrafts(tab)
        ? (this.state.composeSending ? 'Sending...' : (this.state.composeDraftSaving ? 'Saving draft...' : this.state.composeDraftStatus))
        : '',
      composeIsCalendar: tab === 'calendar',
      composeIsTask: tab === 'tasks',
      composeNotCalendar: tab !== 'calendar',
      cTo: this.state.cTo,
      cSubject: this.state.cSubject,
      cBody: this.state.cBody,
      composeCalendarDate: this.state.composeCalendarDate,
      composeCalendarTime: this.state.composeCalendarTime,
      composeCalendarEndDate: this.state.composeCalendarEndDate,
      composeCalendarEndTime: this.state.composeCalendarEndTime,
      composeCalendarLocation: this.state.composeCalendarLocation,
      composeCalendarAttendees: this.state.composeCalendarAttendees,
      composeCalendarReminder: this.state.composeCalendarReminder,
      composeCalendarDateNativeValue: this.normalizeCalendarDate(this.state.composeCalendarDate),
      composeCalendarTimeNativeValue: this.calendarTimeInputValue(this.state.composeCalendarTime),
      onCTo: (e) => this.updateComposeMailField('cTo', e.target.value),
      onCSubject: (e) => this.updateComposeMailField('cSubject', e.target.value),
      onCBody: (e) => this.updateComposeMailField('cBody', e.target.value),
      onComposeRichBody: (e) => this.handleComposeRichBodyInput(e),
      cacheComposeRange: () => this.cacheComposeSelection(),
      keepComposeToolbarSelection: (e) => this.preventComposeToolbarMouseDown(e),
      formatComposeBold: () => this.applyComposeFormat('bold'),
      formatComposeItalic: () => this.applyComposeFormat('italic'),
      formatComposeUnderline: () => this.applyComposeFormat('underline'),
      formatComposeStrike: () => this.applyComposeFormat('strikeThrough'),
      composeAttachmentInfo: () => this.showComposeAttachmentInfo(),
      startComposeDrag: (e) => this.startComposeDrag(e),
      onComposeCalendarDate: (e) => this.setState({ composeCalendarDate: this.formatCalendarTypedDate(e.target.value) }),
      onComposeCalendarTime: (e) => this.setState({ composeCalendarTime: this.formatCalendarTypedTime(e.target.value) }),
      onComposeCalendarEndDate: (e) => this.setState({ composeCalendarEndDate: this.formatCalendarTypedDate(e.target.value) }),
      onComposeCalendarEndTime: (e) => this.setState({ composeCalendarEndTime: this.formatCalendarTypedTime(e.target.value) }),
      onComposeCalendarLocation: (e) => this.setState({ composeCalendarLocation: e.target.value }),
      onComposeCalendarAttendees: (e) => this.setState({ composeCalendarAttendees: e.target.value }),
      onComposeCalendarReminder: (e) => this.setState({ composeCalendarReminder: e.target.value }),
      onComposeCalendarDateNative: (e) => this.setState({ composeCalendarDate: this.formatCalendarDateDisplay(e.target.value) }),
      onComposeCalendarTimeNative: (e) => this.setState({ composeCalendarTime: this.formatCalendarTypedTime(e.target.value) }),
      openComposeCalendarDatePicker: () => this.openNativePicker('qa-compose-calendar-date-native'),
      openComposeCalendarTimePicker: () => this.openNativePicker('qa-compose-calendar-time-native'),
      taskPriority: this.state.taskPriority,
      taskDueDate: this.state.taskDueDate,
      taskDueTime: this.state.taskDueTime,
      taskStatus: this.state.taskStatus,
      taskReminder: this.state.taskReminder,
      taskEditId: this.state.taskEditId,
      onTaskPriority: (e) => this.setState({ taskPriority: e.target.value }),
      onTaskDueDate: (e) => this.setState({ taskDueDate: this.formatCalendarTypedDate(e.target.value) }),
      onTaskDueTime: (e) => this.setState({ taskDueTime: this.formatCalendarTypedTime(e.target.value) }),
      onTaskStatus: (e) => this.setState({ taskStatus: e.target.value }),
      onTaskReminder: (e) => this.setState({ taskReminder: e.target.value }),
      sendCompose: () => {
        if (this.state.tab === 'mail' || this.state.tab === 'voice') {
          void this.sendMailCompose();
          return;
        }
        if (this.state.tab === 'tasks') {
          this.saveTaskFromCompose();
          return;
        }
        if (!this.state.cTo.trim()) {
          this.notify('Add a ' + (composeCfg.f1 || 'value').toLowerCase());
          return;
        }
        if (composeCfg.needAt && !this.state.cTo.includes('@')) {
          this.notify('Enter a valid email address');
          return;
        }
        if (this.state.tab === 'calendar') {
          const selectedDateKey = this.normalizeCalendarDate(this.state.composeCalendarDate);
          const selectedTime = this.normalizeCalendarTime(this.state.composeCalendarTime);
          const endDateKey = this.normalizeCalendarDate(this.state.composeCalendarEndDate || this.state.composeCalendarDate);
          const endTime = this.normalizeCalendarTime(this.state.composeCalendarEndTime || this.state.composeCalendarTime);
          if (!selectedDateKey || !selectedTime || !endDateKey || !endTime) {
            this.notify('Enter a valid start and end time');
            return;
          }
          if (this.calendarStartsAt(endDateKey, endTime) < this.calendarStartsAt(selectedDateKey, selectedTime)) {
            this.notify('End time must be after start time');
            return;
          }
          const title = this.state.cTo.trim();
          const notes = this.state.cBody.trim();
          const event = {
            id: `manual-compose-${selectedDateKey}-${selectedTime}-${title}`,
            sourceMessageId: '',
            time: selectedTime,
            date: selectedDateKey,
            endDate: endDateKey,
            endTime,
            title,
            sub: notes,
            location: String(this.state.composeCalendarLocation || '').trim(),
            attendees: String(this.state.composeCalendarAttendees || '').split(',').map((item) => item.trim()).filter(Boolean),
            reminderMinutes: String(this.state.composeCalendarReminder || '15').trim() || '15',
            color: '#2E8BFF',
            bg: 'rgba(46,139,255,.12)',
            startsAtMs: this.calendarStartsAt(selectedDateKey, selectedTime),
            auto: false,
          };
          this.setState((prev) => {
            const linkedCalendarEvents = [event, ...(prev.linkedCalendarEvents || []).filter((item) => item.id !== event.id)].slice(0, 64);
            this.persistWorkspaceState({ linkedCalendarEvents }, prev.activeAccountId);
            return {
              composeOpen: false,
              cTo: '',
              cSubject: '',
              cBody: '',
              composeCalendarDate: '',
              composeCalendarTime: '',
              composeCalendarEndDate: '',
              composeCalendarEndTime: '',
              composeCalendarLocation: '',
              composeCalendarAttendees: '',
              composeCalendarReminder: '15',
              linkedCalendarEvents,
              calendarFocusDate: selectedDateKey,
            };
          });
          this.notify(composeCfg.success);
          return;
        }
        this.setState({ composeOpen: false });
        this.notify(composeCfg.success);
      },
      saveDraftCompose: () => {
        void this.saveMailDraft();
      },
      toast: this.state.toast,
      bellOpen: this.state.bellOpen,
      toggleBell: () => this.setState((s) => ({ bellOpen: !s.bellOpen })),
      closeBell: () => this.setState({ bellOpen: false }),
      unreadNotificationCount: (this.state.notificationItems || []).filter((item) => !item.read).length ? String((this.state.notificationItems || []).filter((item) => !item.read).length) : '',
      notifications: (this.state.notificationItems || []).map((item) => ({
        ...item,
        bg: item.read ? 'transparent' : 'rgba(46,139,255,.06)',
        weight: item.read ? 500 : 700,
        showDot: !item.read,
        time: new Date(item.time).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
        open: () => {
          this.openNotificationTarget(item);
        },
        markRead: () => {
          this.markNotificationRead(item.id);
        },
      })),
      noNotifications: (this.state.notificationItems || []).length === 0,
      noLabels: labels.length === 0,
      noLabelSearch: !labelNames.length && !!searchLabelText,
      labelSearchQuery,
      onLabelSearch: (e) => this.setState({ labelSearchQuery: e.target.value }),
      hasLabelFilter: !!activeLabelFilter,
      clearLabelFilter: () => this.setState({ activeLabelFilter: '', selectedId: null, selectedMessageCache: null }),
      createLabel: () => this.createLabelPrompt(),
      createAndApplyLabel: () => this.createLabelPrompt({ applyToSelected: true }),
      markAllNotificationsRead: () => {
        this.setState((prev) => {
          const notificationItems = (prev.notificationItems || []).map((item) => ({ ...item, read: true }));
          this.persistWorkspaceState({ notificationItems }, prev.activeAccountId);
          return { notificationItems };
        });
      },
      isDraftMail,
      isTrashMail,
      isArchiveMail,
      isSnoozedMail,
      isSentMail,
      showStandardMailMenu,
      canReply,
      canForward,
      canToggleImportant,
      bodyMarkup: this.renderRichTextContent(sel.bodyText || sel.snippet || ''),
      toggleReadLabel: hasSelection && sel.unread ? 'Mark as read' : 'Mark as unread',
      showCalendarLink: false,
      calendarLinkLabel: '',
      calendarLinkHint: '',
      linkMailToCalendar: () => {
        if (!detailMessage) return;
        const event = this.calendarEventFromMessage(detailMessage);
        if (!event) {
          this.notify('No meeting date or time found for this email');
          return;
        }
        this.setState({ tab: 'calendar' });
        this.notify('Opened in calendar');
      },
      starColor: hasSelection && isStar(sel) ? '#FF9B2E' : '#9AA4AB',
      starFill: hasSelection && isStar(sel) ? 'currentColor' : 'none',
      toggleStar: () => {
        if (!selectedMessage) return;
        void this.doMarkImportant();
      },
      focusReply: () => {
        if (!selectedMessage) return;
        const baseReplyTo = this.replyAddressForMessage(selectedMessage);
        const replyTo = baseReplyTo.includes('@') ? baseReplyTo : `${baseReplyTo}@qynbox.com`;
        const replySubject = selectedMessage.subject && /^re:/i.test(selectedMessage.subject)
          ? selectedMessage.subject
          : `Re: ${selectedMessage.subject || '(No subject)'}`;
        const quotedBody = this.plainTextFromRichText(selectedMessage.bodyText || selectedMessage.snippet || '')
          .split('\n')
          .filter(Boolean)
          .map((line) => `> ${line}`)
          .join('\n');
        const replyAuthor = selectedMessage.email
          ? `${selectedMessage.name || replyTo} <${selectedMessage.email}>`
          : (selectedMessage.name || replyTo);
        const replyPrefix = quotedBody
          ? `\n\nOn ${selectedMessage.time || 'recently'}, ${replyAuthor} wrote:\n${quotedBody}\n`
          : '';
        this.setState({
          composeOpen: true,
          composeDraftId: null,
          composeSending: false,
          composeDraftDirty: false,
          composeDraftSaving: false,
          composeDraftStatus: '',
          composeX: null,
          composeY: null,
          cTo: replyTo,
          cSubject: replySubject,
          cBody: replyPrefix,
          moreOpen: false,
        });
      },
      forwardMessage: () => {
        if (!selectedMessage) return;
        const forwardSubject = selectedMessage.subject && /^fwd:/i.test(selectedMessage.subject)
          ? selectedMessage.subject
          : `Fwd: ${selectedMessage.subject || '(No subject)'}`;
        const forwardedLines = [
          '---------- Forwarded message ---------',
          `From: ${selectedMessage.name || 'Unknown'}${selectedMessage.email ? ` <${selectedMessage.email}>` : ''}`,
          selectedMessage.time ? `Date: ${selectedMessage.time}` : '',
          `Subject: ${selectedMessage.subject || '(No subject)'}`,
          selectedMessage.recipients ? `To: ${selectedMessage.recipients}` : '',
          '',
          this.plainTextFromRichText(selectedMessage.bodyText || selectedMessage.snippet || ''),
        ].filter(Boolean);
        this.setState({
          composeOpen: true,
          composeDraftId: null,
          composeSending: false,
          composeDraftDirty: false,
          composeDraftSaving: false,
          composeDraftStatus: '',
          composeX: null,
          composeY: null,
          cTo: '',
          cSubject: forwardSubject,
          cBody: `\n\n${forwardedLines.join('\n')}`,
          moreOpen: false,
        });
      },
      moreOpen: hasSelection ? this.state.moreOpen : false,
      showManualCalendarAction,
      toggleMore: () => {
        if (!selectedMessage) return;
        this.setState((s) => ({ moreOpen: !s.moreOpen }));
      },
      closeMore: () => this.setState({ moreOpen: false }),
      openManualCalendarEventComposer: () => {
        if (!selectedMessage) return;
        const draftTitle = (selectedMessage.subject || '').trim() || 'Qynbox meeting';
        const text = [selectedMessage.subject, selectedMessage.snippet, selectedMessage.bodyText].filter(Boolean).join(' ');
        const initialDate = this.calendarDateFromText(text) || this.isoCalendarDate(new Date());
        const initialTime = this.calendarTimeInputValue(text) || '16:00';
        this.setState({
          moreOpen: false,
          manualCalendarOpen: true,
          manualCalendarSourceId: selectedMessage.id,
          manualCalendarTitle: draftTitle,
          manualCalendarDate: initialDate,
          manualCalendarTime: initialTime,
          manualCalendarErr: '',
        });
      },
      manualCalendarOpen: this.state.manualCalendarOpen,
      manualCalendarTitle: this.state.manualCalendarTitle,
      manualCalendarDate: this.state.manualCalendarDate,
      manualCalendarTime: this.state.manualCalendarTime,
      manualCalendarErr: this.state.manualCalendarErr,
      closeManualCalendarComposer: () => this.setState({
        manualCalendarOpen: false,
        manualCalendarSourceId: null,
        manualCalendarTitle: '',
        manualCalendarDate: '',
        manualCalendarTime: '',
        manualCalendarErr: '',
      }),
      closeCalendarEventDetail: () => this.setState({ calendarEventDetailId: null }),
      openCalendarEventEditor: () => {
        if (!calendarEventDetail) return;
        this.setState({
          calendarEventEditorOpen: true,
          calendarEventEditId: calendarEventDetail.id,
          calendarEventEditTitle: calendarEventDetail.title || '',
          calendarEventEditDate: this.normalizeCalendarDate(calendarEventDetail.date),
          calendarEventEditTime: this.calendarTimeInputValue(calendarEventDetail.time || ''),
          calendarEventEditNotes: calendarEventDetail.sub || '',
          calendarEventEditErr: '',
        });
      },
      closeCalendarEventEditor: () => this.setState({
        calendarEventEditorOpen: false,
        calendarEventEditId: null,
        calendarEventEditTitle: '',
        calendarEventEditDate: '',
        calendarEventEditTime: '',
        calendarEventEditNotes: '',
        calendarEventEditErr: '',
      }),
      onCalendarEventEditTitle: (e) => this.setState({ calendarEventEditTitle: e.target.value, calendarEventEditErr: '' }),
      onCalendarEventEditDate: (e) => this.setState({ calendarEventEditDate: e.target.value, calendarEventEditErr: '' }),
      onCalendarEventEditTime: (e) => this.setState({ calendarEventEditTime: e.target.value, calendarEventEditErr: '' }),
      onCalendarEventEditNotes: (e) => this.setState({ calendarEventEditNotes: e.target.value, calendarEventEditErr: '' }),
      saveCalendarEventEdit: () => {
        if (!this.state.calendarEventEditId) return;
        const normalizedDate = this.normalizeCalendarDate(this.state.calendarEventEditDate);
        if (!normalizedDate) {
          this.setState({ calendarEventEditErr: 'Enter a valid date.' });
          return;
        }
        const rawTime = String(this.state.calendarEventEditTime || '').trim();
        const normalizedTime = rawTime ? this.normalizeCalendarTime(rawTime) : 'All day';
        if (!normalizedTime) {
          this.setState({ calendarEventEditErr: 'Enter a valid time.' });
          return;
        }
        const nextTitle = String(this.state.calendarEventEditTitle || '').trim();
        if (!nextTitle) {
          this.setState({ calendarEventEditErr: 'Enter an event title.' });
          return;
        }
        const nextNotes = String(this.state.calendarEventEditNotes || '').trim();
        this.setState((prev) => ({
          linkedCalendarEvents: (prev.linkedCalendarEvents || []).map((event) => event.id === prev.calendarEventEditId ? ({
            ...event,
            title: nextTitle,
            date: normalizedDate,
            time: normalizedTime,
            sub: nextNotes,
            startsAtMs: this.calendarStartsAt(normalizedDate, normalizedTime),
          }) : event),
          calendarEventDetailId: prev.calendarEventEditId,
          calendarEventEditorOpen: false,
          calendarEventEditId: null,
          calendarEventEditTitle: '',
          calendarEventEditDate: '',
          calendarEventEditTime: '',
          calendarEventEditNotes: '',
          calendarEventEditErr: '',
          calendarFocusDate: normalizedDate,
        }));
        this.notify('Event updated');
      },
      deleteCalendarEvent: () => {
        if (!calendarEventDetail) return;
        this.setState((prev) => {
          const nextSources = { ...(prev.calendarSourceMessages || {}) };
          if (calendarEventDetail.sourceMessageId) {
            delete nextSources[String(calendarEventDetail.sourceMessageId)];
          }
          return {
            linkedCalendarEvents: (prev.linkedCalendarEvents || []).filter((event) => event.id !== calendarEventDetail.id),
            calendarSourceMessages: nextSources,
            calendarEventDetailId: null,
            calendarEventEditorOpen: false,
            calendarEventEditId: null,
            calendarEventEditTitle: '',
            calendarEventEditDate: '',
            calendarEventEditTime: '',
            calendarEventEditNotes: '',
            calendarEventEditErr: '',
          };
        });
        this.notify('Event deleted');
      },
      onManualCalendarTitle: (e) => this.setState({ manualCalendarTitle: e.target.value, manualCalendarErr: '' }),
      onManualCalendarDate: (e) => this.setState({ manualCalendarDate: e.target.value, manualCalendarErr: '' }),
      onManualCalendarTime: (e) => this.setState({ manualCalendarTime: e.target.value, manualCalendarErr: '' }),
      openTaskFromMessage: () => {
        if (!selectedMessage) return;
        this.setState({ moreOpen: false });
        this.openTaskComposer(selectedMessage, linkedTask);
      },
      linkedTaskTitle: linkedTask ? linkedTask.title : '',
      linkedTaskMeta: linkedTask ? [linkedTask.status, linkedTask.priority, linkedTask.dueDate ? this.calendarDateLabel(linkedTask.dueDate, { month: 'short', day: 'numeric' }) : 'No due date'].filter(Boolean).join(' · ') : '',
      hasLinkedTask: !!linkedTask,
      saveManualCalendarEvent: () => {
        if (!manualCalendarSourceMessage) {
          this.setState({ manualCalendarErr: 'Select an email first.' });
          return;
        }
        const normalizedDate = this.normalizeCalendarDate(this.state.manualCalendarDate);
        if (!normalizedDate) {
          this.setState({ manualCalendarErr: 'Enter the date as YYYY-MM-DD.' });
          return;
        }
        const normalizedTime = this.normalizeCalendarTime(this.state.manualCalendarTime);
        if (!normalizedTime) {
          this.setState({ manualCalendarErr: 'Enter time like 4 PM or 16:30.' });
          return;
        }
        const event = this.calendarEventFromMessage(manualCalendarSourceMessage, {
          manual: true,
          draft: {
            title: String(this.state.manualCalendarTitle || '').trim() || 'Qynbox meeting',
            date: normalizedDate,
            time: normalizedTime,
          },
        });
        if (!event) {
          this.notify('Calendar event could not be created');
          return;
        }
        this.setState((prev) => ({
          moreOpen: false,
          manualCalendarOpen: false,
          manualCalendarSourceId: null,
          manualCalendarTitle: '',
          manualCalendarDate: '',
          manualCalendarTime: '',
          manualCalendarErr: '',
          tab: 'calendar',
          linkedCalendarEvents: [event, ...(prev.linkedCalendarEvents || []).filter((item) => item.id !== event.id)].slice(0, 64),
        }));
        this.notify('Added to calendar');
      },
      doArchive: () => {
        if (!selectedMessage) return;
        this.setState({ moreOpen: false });
        void this.doArchive();
      },
      doMarkUnread: () => {
        if (!selectedMessage) return;
        this.setState({ moreOpen: false });
        void this.performMessageAction('unread', selectedMessage);
      },
      doMarkRead: () => {
        if (!selectedMessage) return;
        this.setState({ moreOpen: false });
        void this.performMessageAction('read', selectedMessage);
      },
      doToggleReadState: () => {
        if (!selectedMessage) return;
        this.setState({ moreOpen: false });
        void this.performMessageAction(selectedMessage.unread ? 'read' : 'unread', selectedMessage);
      },
      doSnooze: () => {
        if (!selectedMessage) return;
        this.setState({ moreOpen: false });
        void this.performMessageAction('snoozed', selectedMessage);
      },
      doDelete: () => {
        if (!selectedMessage) return;
        this.setState({ moreOpen: false });
        void this.doDelete();
      },
      doMoveToInbox: () => {
        if (!selectedMessage) return;
        this.setState({ moreOpen: false });
        void this.performMessageAction('inbox', selectedMessage);
      },
      doEditDraft: () => {
        if (!selectedMessage) return;
        this.setState({
          moreOpen: false,
          composeOpen: true,
          composeDraftId: selectedMessage.providerMessageId || null,
          composeSending: false,
          composeDraftDirty: false,
          composeDraftSaving: false,
          composeDraftStatus: '',
          composeX: null,
          composeY: null,
          cTo: selectedMessage.recipients || '',
          cSubject: selectedMessage.subject || '',
          cBody: selectedMessage.bodyText || selectedMessage.snippet || '',
        });
      },
      clearLabels: () => {
        if (!selectedMessage) return;
        this.setState({ moreOpen: false });
        void this.performLabelAction('', 'clear', bulkMessageIds);
      },
      hasSelection,
      noSelection: !hasSelection,
      replyText: this.state.replyText,
      onReply: (e) => this.setState({ replyText: e.target.value }),
      sendReply: () => {
        if (!this.state.activeAccountId) {
          this.notify('Connect a Qynbox ID first');
          return;
        }
        if (!this.state.replyText.trim()) {
          this.notify('Write a reply first');
          return;
        }
        const replyTarget = this.replyAddressForMessage(selectedMessage);
        if (!selectedMessage || !replyTarget) {
          this.notify('Select a message first');
          return;
        }
        void (async () => {
          try {
            const { recipients, invalid } = this.normalizeQynboxRecipients(replyTarget);
            if (invalid.length || !recipients.length) {
              this.notify(`Invalid reply target: ${replyTarget}`);
              return;
            }
            const subject = selectedMessage.subject && /^re:/i.test(selectedMessage.subject) ? selectedMessage.subject : `Re: ${selectedMessage.subject || '(No subject)'}`;
            await this.emailRequest(`/v1/email/accounts/${encodeURIComponent(this.state.activeAccountId)}/messages/send`, {
              method: 'POST',
              body: {
                to: recipients,
                subject,
                body: this.state.replyText.trim(),
              },
            }, this.state.activeAccountId);
            this.setState({ replyText: '' });
            this.notify('Reply sent');
          } catch (error) {
            this.notify(error instanceof Error ? error.message : 'Reply failed');
          }
        })();
      },
      replyChips,
      listTitle: folderLabels[af] || 'Inbox',
      emptyMailTitle: hasSearch ? 'No search results' : ('Nothing in ' + (folderLabels[af] || 'Inbox')),
      emptyMailSub: hasSearch ? ('No messages matched "' + searchTerm + '".') : "You're all caught up here.",
      hasEmails,
      noEmails: !hasEmails,
      hasSearch,
      searchTerm,
      taskEmpty: tab === 'tasks' && !hasSearch && taskCols.every((col) => col.items.length === 0),
      noTaskEmpty: !(tab === 'tasks' && !hasSearch && taskCols.every((col) => col.items.length === 0)),
      taskSearchEmpty: tab === 'tasks' && hasSearch && taskCols.length === 0,
      noTaskSearchEmpty: !(tab === 'tasks' && hasSearch && taskCols.length === 0),
      openCalendarView: () => this.setState({ tab: 'calendar', calView: 'week', calendarFocusDate: focusedDateKey }),
      openTaskComposer: () => this.openTaskComposer(),
      setDayView: () => this.setState({ calView: 'day', calendarFocusDate: focusedDateKey }),
      setWeekView: () => this.setState({ calView: 'week', calendarFocusDate: focusedDateKey }),
      setMonthView: () => this.setState({ calView: 'month', calendarFocusDate: focusedDateKey }),
      prevCalendarRange: () => this.setState({ calendarFocusDate: this.shiftCalendarFocus(focusedDateKey, this.state.calView, -1) }),
      nextCalendarRange: () => this.setState({ calendarFocusDate: this.shiftCalendarFocus(focusedDateKey, this.state.calView, 1) }),
      todayCalendarRange: () => this.setState({ calendarFocusDate: todayKey }),
      calHeading: this.state.calView === 'month'
        ? focusedDate.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
        : this.state.calView === 'day'
          ? focusedDate.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
          : `Week of ${weekStart.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} - ${weekEnd.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`,
      showWeekStrip: this.state.calView === 'week',
      showAgenda: this.state.calView !== 'month',
      showMonth: this.state.calView === 'month',
      miniMonthHeading,
      miniMonthValue,
      miniYearValue,
      miniMonthOptions,
      miniYearOptions,
      miniMonthGrid,
      calendarSidebarCalendars,
      onMiniMonthChange: (e) => this.setState({
        calendarFocusDate: this.calendarFocusWithMonthYear(focusedDateKey, e.target.value, miniYearValue),
      }),
      onMiniYearChange: (e) => this.setState({
        calendarFocusDate: this.calendarFocusWithMonthYear(focusedDateKey, miniMonthValue, e.target.value),
      }),
      dayCol: this.state.calView === 'day' ? '#0B1417' : '#5A666E',
      dayBg: this.state.calView === 'day' ? '#fff' : 'transparent',
      dayShadow: this.state.calView === 'day' ? '0 4px 12px -6px rgba(11,20,23,.4)' : 'none',
      weekCol: this.state.calView === 'week' ? '#0B1417' : '#5A666E',
      weekBg: this.state.calView === 'week' ? '#fff' : 'transparent',
      weekShadow: this.state.calView === 'week' ? '0 4px 12px -6px rgba(11,20,23,.4)' : 'none',
      monthCol: this.state.calView === 'month' ? '#0B1417' : '#5A666E',
      monthBg: this.state.calView === 'month' ? '#fff' : 'transparent',
      monthShadow: this.state.calView === 'month' ? '0 4px 12px -6px rgba(11,20,23,.4)' : 'none',
      monthGrid,
      taskFilters,
      tasksHeading,
      hasActiveAccount,
      noActiveAccount: !hasActiveAccount,
      activeAccountName,
      activeAccountEmail,
      activeAccountInitial,
      settingsFullName: this.state.settingsFullName,
      settingsProfileImage: this.state.settingsProfileImage,
      settingsPassword: this.state.settingsPassword,
      settingsTimezone: this.state.settingsTimezone,
      settingsTheme: this.state.settingsTheme,
      settingsNotifications: this.state.settingsNotifications,
      settingsThemeOptions,
      settingsNotificationOptions,
      settingsThemeLabel,
      settingsNotificationLabel,
      settingsPreviewName,
      settingsHasProfileImage,
      settingsProfileImageCss: settingsHasProfileImage ? ('url("' + String(this.state.settingsProfileImage || '').replace(/"/g, '%22') + '")') : 'none',
      noSettingsProfileImage: !settingsHasProfileImage,
      settingsSaveLabel: this.state.settingsSaving ? 'Saving...' : 'Save settings',
      settingsSaveBg: this.state.settingsSaving ? 'linear-gradient(100deg,#7AAECF,#97AFC0)' : 'linear-gradient(100deg,#06C6A9,#2E8BFF)',
      onSettingsFullName: (e) => this.setState({ settingsFullName: e.target.value }),
      onSettingsProfileImage: (e) => this.setState({ settingsProfileImage: e.target.value }),
      onSettingsPassword: (e) => this.setState({ settingsPassword: e.target.value }),
      onSettingsTimezone: (e) => this.setState({ settingsTimezone: e.target.value }),
      onSettingsTheme: (e) => { const v = e.target.value; this.setState({ settingsTheme: v }); try { const t = v === 'dark' ? 'dark' : (v === 'light' ? 'light' : ((window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light')); document.documentElement.setAttribute('data-qynbox-theme', t); localStorage.setItem('qynboxUiTheme', t); } catch (err) {} },
      onSettingsNotifications: (e) => this.setState({ settingsNotifications: e.target.value }),
      saveSettings: () => {
        void this.saveSettings();
      },
      acctMenu: this.state.acctMenu,
      acctRing: this.state.acctMenu ? 'rgba(255,255,255,.6)' : 'rgba(255,255,255,.18)',
      toggleAcctMenu: () => this.setState((s) => ({ acctMenu: !s.acctMenu })),
      closeAcctMenu: () => this.setState({ acctMenu: false }),
      accounts: this.state.accounts.map((a) => ({
        ...a,
        active: a.id === this.state.activeAccountId,
        switch: () => this.switchAccount(a.id)
      })),
      openConnect: () => {
        
        this.setState({
          acctMenu: false,
          connectOpen: true,
          connectStep: 'form',
          cEmail: '',
          cPwd: '',
          cErr: '',
          cShow: false,
        });
      },
      closeConnect: () => {
        
        this.setState({ connectOpen: false });
      },
      signOut: () => {
        const s = this.state;
        const remaining = s.accounts.filter((a) => a.id !== s.activeAccountId);
        this.saveConnections(remaining.map((item) => ({ id: item.id, email: item.email, token: item.token || '' })));
        if (remaining.length === 0) {
          localStorage.removeItem('qynboxActiveAccountId');
          localStorage.removeItem('qynboxActiveEmail');
          localStorage.removeItem('qynboxActiveSessionToken');
          localStorage.removeItem('qynboxConnections');
          window.location.href = 'Qynbox Auth.dc.html';
          return;
        }
        localStorage.setItem('qynboxActiveAccountId', remaining[0].id);
        localStorage.setItem('qynboxActiveEmail', remaining[0].email);
        localStorage.setItem('qynboxActiveSessionToken', remaining[0].token || '');
        this.setState({ accounts: remaining, activeAccountId: remaining[0].id, ...this.settingsStateFromAccount(remaining[0]) });
        void this.loadMailbox(remaining[0].id, s.activeFolder || 'inbox');
      },
      connectOpen: this.state.connectOpen,
      connectForm: this.state.connectStep !== 'done',
      connectDone: this.state.connectStep === 'done',
      connecting: this.state.connectStep === 'connecting',
      notConnecting: this.state.connectStep === 'form',
      cEmail: this.state.cEmail,
      cPwd: this.state.cPwd,
      cErr: this.state.cErr,
      onCEmail: (e) => this.setState({ cEmail: e.target.value, cErr: '' }),
      onCPwd: (e) => this.setState({ cPwd: e.target.value, cErr: '' }),
      cPwdType: this.state.cShow ? 'text' : 'password',
      cEye: this.eye(this.state.cShow),
      toggleCPwd: () => this.setState((s) => ({ cShow: !s.cShow })),
      stop: (e) => e.stopPropagation(),
      doConnect: () => {
        void this.doConnect();
      },
      cmdBusy: this.state.cmdBusy,
      cmdReady: !this.state.cmdBusy,
      cmdBorder: this.state.cmdBusy || this.state.listening ? 'rgba(6,198,169,.5)' : 'rgba(11,20,23,.12)',
      cmdShadow: this.state.cmdBusy || this.state.listening ? '0 0 0 4px rgba(6,198,169,.14)' : '0 6px 18px -12px rgba(11,20,23,.4)',
      waveSm: this.makeWave(16, 26),
      waveLg: this.makeWave(28, 64)
    };
  }
}

