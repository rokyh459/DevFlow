chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false })
  chrome.contextMenus.create({
    id: 'devflow-add-task',
    title: 'Add to DevFlow',
    contexts: ['selection'],
  })
})

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId === 'devflow-add-task') {
    chrome.storage.local.set({ devflow_quick_capture: info.selectionText })
  }
})
