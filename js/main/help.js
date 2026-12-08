(function(global){
  'use strict';

  const doc = global.document;
  if(!doc){ return; }

  const dialog = doc.getElementById('helpAboutDialog');
  const closeButton = doc.getElementById('helpAboutDialogClose');
  const tabs = Array.from(doc.querySelectorAll('#helpAboutDialog [data-help-section-target]'));
  const panels = Array.from(doc.querySelectorAll('#helpAboutDialog [data-help-section]'));

  const content = dialog?.querySelector('.help-center__content');
  const guideReader = dialog?.querySelector('.help-guide__reader');
  const guideSidebar = dialog?.querySelector('.help-guide__sidebar');
  const guideSearch = doc.getElementById('helpGuideSearch');
  const guideStatus = doc.getElementById('helpGuideSearchStatus');
  const guideEmpty = doc.getElementById('helpGuideNoResults');
  const guideNavigation = doc.getElementById('helpGuideChapters');
  // Help UI state is local to this dialog and independent of all workspace owners.
  const chapters = Array.from(dialog?.querySelectorAll('[data-guide-chapter]') || []).map(section => {
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'help-guide__chapter-button';
    button.textContent = section.querySelector('h3').textContent;
    guideNavigation.appendChild(button);
    return { section, button, text: section.textContent.toLowerCase() };
  });
  let activeChapter = chapters[0];

  function showChapter(chapter){
    activeChapter = chapter;
    chapters.forEach(entry => {
      const selected = entry === chapter;
      entry.section.hidden = !selected;
      if(selected){ entry.button.setAttribute('aria-current', 'true'); }
      else { entry.button.removeAttribute('aria-current'); }
    });
    if(content){ content.scrollTop = 0; }
    if(guideReader){ guideReader.scrollTop = 0; }
  }

  function searchGuide(){
    const terms = guideSearch.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matches = chapters.filter(chapter => terms.every(term => chapter.text.includes(term)));
    chapters.forEach(chapter => { chapter.button.hidden = !matches.includes(chapter); });
    // Reveal matching folded reference entries when searching their contents.
    // Native details elements own their expansion state; no graph state is read.
    chapters.forEach(chapter => {
      chapter.section.querySelectorAll('[data-guide-component]').forEach(entry => {
        entry.open = terms.length > 0 && terms.every(term => entry.textContent.toLowerCase().includes(term));
      });
    });
    guideStatus.textContent = terms.length ? `${matches.length} matching chapter${matches.length === 1 ? '' : 's'}` : '';
    guideEmpty.hidden = matches.length > 0;
    showChapter(matches.includes(activeChapter) ? activeChapter : matches[0]);
  }

  function resetGuide(){
    if(!guideSearch){ return; }
    guideSearch.value = '';
    if(guideSidebar){ guideSidebar.scrollTop = 0; }
    activeChapter = chapters[0];
    searchGuide();
  }

  function setActiveSection(sectionId, options = {}){
    const selectedTab = tabs.find(tab => tab.dataset.helpSectionTarget === sectionId);
    if(!selectedTab){ return false; }
    tabs.forEach(tab => {
      const selected = tab === selectedTab;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
    });
    panels.forEach(panel => {
      panel.hidden = panel.dataset.helpSection !== sectionId;
    });
    if(content){ content.scrollTop = 0; }
    if(options.focus){ selectedTab.focus(); }
    return true;
  }

  function closeDialog(options = {}){
    if(!dialog || dialog.hidden){ return false; }
    const modal = global.Shared?.modalLifecycle;
    if(modal?.isOpen?.(dialog)){
      return modal.close(dialog, { restoreFocus: options.restoreFocus !== false });
    }
    dialog.hidden = true;
    dialog.setAttribute('aria-hidden', 'true');
    if(options.restoreFocus !== false){ options.returnFocus?.focus?.(); }
    return true;
  }

  function openDialog(trigger){
    if(!dialog || !dialog.hidden){ return false; }
    dialog.querySelectorAll('.help-disclosure[open]').forEach(entry => { entry.open = false; });
    resetGuide();
    setActiveSection('user-guide');
    const modal = global.Shared?.modalLifecycle;
    if(typeof modal?.open === 'function'){
      return !!modal.open(dialog, {
        initialFocus: '#helpAboutDialogClose',
        returnFocus: trigger || doc.activeElement,
        onEscape: () => closeDialog({ reason: 'escape' })
      });
    }
    dialog.hidden = false;
    dialog.setAttribute('aria-hidden', 'false');
    closeButton?.focus?.();
    return true;
  }

  function handleClick(event){
    const target = event.target;
    if(!target || typeof target.closest !== 'function'){ return; }
    const openTrigger = target.closest('[data-help-open]');
    if(openTrigger){
      event.preventDefault();
      openDialog(openTrigger);
      return;
    }
    const tab = target.closest('#helpAboutDialog [data-help-section-target]');
    if(tab){
      event.preventDefault();
      setActiveSection(tab.dataset.helpSectionTarget);
      return;
    }
    if(target === closeButton || target.hasAttribute('data-help-dialog-close')){
      event.preventDefault();
      closeDialog({ reason: target === closeButton ? 'close-button' : 'backdrop' });
    }
  }

  function handleTabKeydown(event){
    const currentTab = event.target?.closest?.('#helpAboutDialog [data-help-section-target]');
    if(!currentTab){ return; }
    const currentIndex = tabs.indexOf(currentTab);
    let nextIndex = currentIndex;
    if(event.key === 'ArrowRight'){
      nextIndex = (currentIndex + 1) % tabs.length;
    }else if(event.key === 'ArrowLeft'){
      nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    }else if(event.key === 'Home'){
      nextIndex = 0;
    }else if(event.key === 'End'){
      nextIndex = tabs.length - 1;
    }else{
      return;
    }
    event.preventDefault();
    setActiveSection(tabs[nextIndex]?.dataset?.helpSectionTarget, { focus: true });
  }

  if(dialog){
    doc.addEventListener('click', handleClick);
    dialog.addEventListener('keydown', handleTabKeydown);
    chapters.forEach(chapter => chapter.button.addEventListener('click', () => showChapter(chapter)));
    guideSearch?.addEventListener('input', searchGuide);
    resetGuide();
    setActiveSection('user-guide');
  }

  global.GraphitixHelp = Object.freeze({
    open: openDialog,
    close: closeDialog,
    setActiveSection
  });
})(window);
