// ======================================================
// UI.Camera
// ======================================================
// PURPOSE: Existing game functions grouped by responsibility.
// Shared classic-script state remains authoritative.
// ======================================================

  // Fit is always the entire-map minimum; width and height are explicit modes.
  let cameraFitMode = 'entire';
  let tacticalCamera = null;
  let cameraTransition = null;
  function cancelCameraTransition() {
    if (cameraTransition) cancelAnimationFrame(cameraTransition.frame);
    cameraTransition = null;
  }
  function animateCamera(target, tacticalWidth = false) {
    target = clampCameraPose({...target});
    if (cameraTransition && cameraTransition.tacticalWidth === tacticalWidth && ['x','y','zoom'].every(k=>Math.abs(cameraTransition.target[k]-target[k])<0.001)) return;
    cancelCameraTransition();
    const start = {x:camera.x,y:camera.y,zoom:camera.zoom};
    if (board.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches || ['x','y','zoom'].every(k=>Math.abs(start[k]-target[k])<0.001)) {
      Object.assign(camera,target); paintCamera(); return;
    }
    const transition = {target,tacticalWidth,frame:0,startTime:performance.now()};
    cameraTransition = transition;
    function step(now) {
      if (cameraTransition !== transition) return;
      if (board.hidden) { cancelCameraTransition(); return; }
      const t = Math.min(1,Math.max(0,(now-transition.startTime)/600));
      const e = t<0.5 ? 4*t*t*t : 1-Math.pow(-2*t+2,3)/2;
      for (const k of ['x','y','zoom']) camera[k] = t===1 ? target[k] : start[k]+(target[k]-start[k])*e;
      paintCamera(true);
      if (t<1) transition.frame=requestAnimationFrame(step); else cameraTransition=null;
    }
    transition.frame=requestAnimationFrame(step);
  }
  function tacticalFitWidthPose() {
    const width = battlefieldViewport.clientWidth, height = battlefieldViewport.clientHeight;
    const bw = battlefieldTable.offsetWidth;
    if (board.hidden || !width || !height || !bw || !camera.fit || !camera.zoom) return null;
    const zoom = Math.min(camera.zoom, Math.max(1, width / (bw * camera.fit)));
    const ratio = zoom / camera.zoom;
    return clampCameraPose({zoom, x:(width-bw*camera.fit*zoom)/2,
      y:height/2-(height/2-camera.y)*ratio});
  }
  function fitTacticalCameraWidth() {
    const target = tacticalFitWidthPose();
    if (!target) return;
    cameraFitMode = 'manual';
    portraitMovementAnchor = null;
    animateCamera(target, true);
  }
  function lockTacticalCamera() {
    if (tacticalCamera) return;
    const saved = {mode:cameraFitMode, zoom:camera.zoom, x:camera.x, y:camera.y, width:camera.width, height:camera.height, fit:camera.fit};
    const target = tacticalFitWidthPose() || saved;
    tacticalCamera = saved;
    cameraFitMode = 'manual';
    paintCamera();
    animateCamera(target.zoom > saved.zoom ? saved : target, true);
  }
  function unlockTacticalCamera(restore = true) {
    if (!tacticalCamera) return;
    const saved = tacticalCamera;
    tacticalCamera = null;
    cameraFitMode = saved.mode;
    portraitMovementAnchor = null;
    cancelCameraTransition();
    if (restore) {
      if (saved.mode === 'manual') animateCamera(saved);
      else {
        const width=battlefieldViewport.clientWidth,height=battlefieldViewport.clientHeight;
        const bw=battlefieldTable.offsetWidth,bh=battlefieldTable.offsetHeight;
        if (!width || !height || !bw || !bh || !camera.fit) { scheduleCameraMeasure(); return; }
        const requested=saved.mode==='width'?width/bw:saved.mode==='height'?height/bh:
          board.hasAttribute('data-portrait-play')?height/bh:board.hasAttribute('data-map-focus')?width/bw:Math.min(width/bw,height/bh);
        const scale=Math.min(requested,cameraMaxScale(width,height,bw,bh));
        animateCamera({zoom:Math.max(1,scale/camera.fit),x:(width-bw*scale)/2,y:(height-bh*scale)/2});
      }
    } else scheduleCameraMeasure();
  }
  // Desktop retains the eight-tile ceiling; touch layouts can cover the viewer.
  function cameraMaxScale(width, height, boardWidth, boardHeight) {
    const rows = table.rows.length, columns = table.rows[0]?.cells.length ?? 0;
    if (!rows || !columns || !width || !height || !boardWidth || !boardHeight) return 0;
    // Portrait zoom is measured vertically, independently of the map aspect ratio.
    if (board.hasAttribute('data-portrait-play')) return height * rows / (boardHeight * Math.min(8, rows));
    const tileLimit = Math.min(
      width / (boardWidth * Math.min(8, columns) / columns),
      height / (boardHeight * Math.min(8, rows) / rows)
    );
    if (!window.matchMedia('(pointer: coarse), (any-pointer: coarse) and (max-width: 950px)').matches) return tileLimit;
    const widthFit = width / boardWidth, heightFit = height / boardHeight;
    return Math.max(tileLimit, widthFit, heightFit, 3 * Math.min(widthFit, heightFit));
  }

  function cameraZoomLimit() {
    const maximum = cameraMaxScale(battlefieldViewport.clientWidth, battlefieldViewport.clientHeight,
      battlefieldTable.offsetWidth, battlefieldTable.offsetHeight);
    return maximum > 0 && camera.fit > 0 ? Math.max(1, maximum / camera.fit) : 1;
  }
  // Allow the first row to be dragged clear of portrait shortcuts without changing fit.
  function portraitPanInset() {
    if (!board.hasAttribute('data-portrait-play')) return 0;
    const shortcuts = board.querySelector('.portrait-play nav');
    return shortcuts ? shortcuts.offsetHeight + 18 : 0; // Tall sprites extend above their tile.
  }

  function cameraCanPan() {
    const scale = camera.fit * camera.zoom;
    return battlefieldTable.offsetWidth * scale > battlefieldViewport.clientWidth + 1 ||
      battlefieldTable.offsetHeight * scale + 2 * portraitPanInset() > battlefieldViewport.clientHeight + 1;
  }

  function clampCameraPose(pose) {
    const limit = cameraZoomLimit();
    const nextZoom = Math.min(limit, Math.max(1, pose.zoom));
    if (pose.zoom !== nextZoom && pose.zoom > 0) {
      const ratio = nextZoom / pose.zoom;
      const x = battlefieldViewport.clientWidth / 2, y = battlefieldViewport.clientHeight / 2;
      pose.x = x - (x - pose.x) * ratio;
      pose.y = y - (y - pose.y) * ratio;
      pose.zoom = nextZoom;
    }
    const scale = camera.fit * pose.zoom;
    const clampAxis = (offset, available, size) => size <= available
      ? (available - size) / 2
      : Math.max(available - size, Math.min(0, offset));
    pose.x = clampAxis(pose.x, battlefieldViewport.clientWidth, battlefieldTable.offsetWidth * scale);
    const spare = battlefieldViewport.clientHeight - battlefieldTable.offsetHeight * scale;
    const topLimit = Math.max(spare / 2, portraitPanInset());
    pose.y = Math.max(Math.min(spare, spare / 2), Math.min(topLimit, pose.y));
    return {x:pose.x,y:pose.y,zoom:pose.zoom};
  }
  function paintCamera(animated = false) {
    if (!animated) cancelCameraTransition();
    Object.assign(camera,clampCameraPose(camera));
    const limit = cameraZoomLimit(), scale = camera.fit * camera.zoom;
    battlefieldTable.style.transform = `translate(${camera.x}px, ${camera.y}px) scale(${scale})`;
    cameraZoom.value = `${Math.round(camera.zoom * 100)}%`;
    cameraOut.disabled = Boolean(tacticalCamera) || camera.zoom <= 1;
    cameraIn.disabled = Boolean(tacticalCamera) || camera.zoom >= limit - 1e-9;
    battlefieldViewport.classList.toggle('is-zoomed', cameraCanPan());
    for (const [id, mode] of [['camera-fit','entire'],['camera-fit-width','width'],['camera-fit-height','height']]) {
      const control = document.getElementById(id);
      if (control) { control.disabled = Boolean(tacticalCamera); control.setAttribute('aria-pressed', String(cameraFitMode === mode)); }
    }
    positionUnitActions();
  }

  function measureCamera() {
    cameraFrame = 0;
    const boardWidth = battlefieldTable.offsetWidth;
    const boardHeight = battlefieldTable.offsetHeight;
    if (!battlefieldViewport.clientWidth || !boardWidth || !boardHeight) return;
    battlefieldViewport.style.setProperty('--battlefield-aspect-ratio', `${boardWidth} / ${boardHeight}`);
    const top = battlefieldViewport.getBoundingClientRect().top - cameraRoot.getBoundingClientRect().top;
    const frameChrome = battlefieldViewport.parentElement.offsetHeight - battlefieldViewport.offsetHeight;
    const available = document.documentElement.clientHeight - top - frameChrome - 12;
    if (!battlefieldViewport.closest('.board-screen').hasAttribute('data-proportional-hud')) {
      battlefieldViewport.style.setProperty('--battlefield-height', `${Math.max(200, Math.floor(available))}px`);
    }
    const width = battlefieldViewport.clientWidth;
    const height = battlefieldViewport.clientHeight;
    if (!width || !height) return;
    const widthFit = width / boardWidth, heightFit = height / boardHeight;
    const maxScale = cameraMaxScale(width, height, boardWidth, boardHeight);
    if (!maxScale) return;
    const fit = Math.min(widthFit, heightFit);
    const maxZoom = Math.max(1, maxScale / fit);
    if (cameraTransition && width === camera.width && height === camera.height && fit === camera.fit) return;
    const resumeTacticalWidth = cameraTransition?.tacticalWidth === true;
    cancelCameraTransition();
    const previousScale = camera.fit * camera.zoom;
    const requested = cameraFitMode === 'width' ? widthFit : cameraFitMode === 'height' ? heightFit
      : board.hasAttribute('data-portrait-play') ? heightFit
      : board.hasAttribute('data-map-focus') ? widthFit : fit;
    const desired = Math.min(requested, maxScale);
    camera.zoom = Math.min(maxZoom, Math.max(1, camera.zoom));
    if (cameraFitMode !== 'manual') {
      camera.zoom = Math.max(1, desired / fit);
      camera.x = (width - boardWidth * desired) / 2;
      camera.y = (height - boardHeight * desired) / 2;
    }
    if (cameraFitMode === 'manual' && camera.width && camera.height && previousScale > 0) {
      const ratio = fit * camera.zoom / previousScale;
      camera.x = width / 2 - (camera.width / 2 - camera.x) * ratio;
      camera.y = height / 2 - (camera.height / 2 - camera.y) * ratio;
    }
    Object.assign(camera, { fit, width, height });
    paintCamera();
    if (resumeTacticalWidth) fitTacticalCameraWidth();
  }

  function scheduleCameraMeasure() {
    if (!cameraFrame) cameraFrame = requestAnimationFrame(measureCamera);
  }

  function fitBattlefield(mode = 'entire') {
    if (tacticalCamera) return;
    cancelCameraTransition();
    portraitMovementAnchor = null;
    cameraFitMode = ['entire','width','height'].includes(mode) ? mode : 'entire';
    camera.zoom = 1;
    camera.x = camera.y = 0;
    scheduleCameraMeasure();
  }

  function zoomBattlefield(factor, x = battlefieldViewport.clientWidth / 2, y = battlefieldViewport.clientHeight / 2, dx = 0, dy = 0) {
    if (tacticalCamera) {
      if (!dx && !dy) return;
      cancelCameraTransition(); camera.x += dx; camera.y += dy; paintCamera(); return;
    }
    cancelCameraTransition();
    portraitMovementAnchor = null;
    cameraFitMode = 'manual';
    const zoom = Math.min(cameraZoomLimit(), Math.max(1, camera.zoom * factor));
    const ratio = zoom / camera.zoom;
    camera.x = x - (x - camera.x) * ratio + dx;
    camera.y = y - (y - camera.y) * ratio + dy;
    camera.zoom = zoom;
    paintCamera();
  }

  // Keep movement within two tiles of the current camera focus stationary.
  let portraitMovementAnchor = null;
  const portraitLastMoved = new Map();
  function rememberPortraitMove(marker) {
    portraitLastMoved.set(marker.dataset.faction, marker);
  }
  function focusPortraitFaction(overview = false) {
    if (tacticalCamera) return;
    if (!board.hasAttribute('data-portrait-play') || board.hidden) return;
    if (!camera.fit) measureCamera();
    if (!camera.fit) return;
    const units = [...table.querySelectorAll('td > .unit')].filter(unit => unit.dataset.faction === activeFaction);
    if (!units.length) return;
    const last = portraitLastMoved.get(activeFaction);
    if (!overview && units.includes(last)) { centerPortraitMovement(last, true); return; }
    const target = portraitFactionPose();
    if (target) { cameraFitMode = 'manual'; portraitMovementAnchor = null; animateCamera(target); }
  }
  function portraitFactionPose() {
    if (!camera.fit || board.hidden || !board.hasAttribute('data-portrait-play')) return null;
    const units = [...table.querySelectorAll('td > .unit')].filter(unit=>unit.dataset.faction===activeFaction);
    if (!units.length) return null;
    const height = battlefieldViewport.clientHeight, width = battlefieldViewport.clientWidth;
    const scale = Math.min(height * table.rows.length / (battlefieldTable.offsetHeight * 10), width * table.rows[0].cells.length / (battlefieldTable.offsetWidth * 4));
    const zoom = Math.min(cameraZoomLimit(),Math.max(1,scale/camera.fit));
    const ratio = zoom/camera.zoom;
    const pose = clampCameraPose({zoom,x:width/2-(width/2-camera.x)*ratio,y:height/2-(height/2-camera.y)*ratio});
    const view = battlefieldViewport.getBoundingClientRect();
    const tiles = units.map(unit=>unit.closest('td').getBoundingClientRect());
    const cx = tiles.reduce((sum,t)=>sum+(t.left+t.right)/2,0)/tiles.length-view.left;
    const cy = tiles.reduce((sum,t)=>sum+(t.top+t.bottom)/2,0)/tiles.length-view.top;
    pose.x += width/2-(pose.x+(cx-camera.x)*ratio);
    pose.y += height/2-(pose.y+(cy-camera.y)*ratio);
    return clampCameraPose(pose);
  }
  function cameraTargetRectPose(rect, center = true) {
    const view = battlefieldViewport.getBoundingClientRect();
    const pose = cameraTransition?.target || camera;
    const ratio = pose.zoom / camera.zoom;
    const left = view.left + pose.x + (rect.left-view.left-camera.x)*ratio;
    const top = view.top + pose.y + (rect.top-view.top-camera.y)*ratio;
    const right = left + rect.width*ratio, bottom = top + rect.height*ratio;
    const offset = (start,end,min,max) => start<min ? min-start : end>max ? max-end : 0;
    return {zoom:pose.zoom,x:pose.x+(center?(view.left+view.right-left-right)/2:offset(left,right,view.left,view.right)),
      y:pose.y+(center?(view.top+view.bottom-top-bottom)/2:offset(top,bottom,view.top,view.bottom))};
  }
  function centerPortraitMovement(marker, force = false, visualCell = null) {
    if (tacticalCamera) return;
    if (!board.hasAttribute('data-portrait-play') || board.hidden || !camera.fit) return;
    const cell = visualCell || marker?.closest('td');
    if (!cell || !battlefieldViewport.contains(cell)) return;
    const row = cell.parentElement.rowIndex, column = cell.cellIndex;
    if (!force && portraitMovementAnchor?.marker === marker &&
        Math.max(Math.abs(row - portraitMovementAnchor.row), Math.abs(column - portraitMovementAnchor.column)) <= 2) return;
    cameraFitMode = 'manual';
    portraitMovementAnchor = { marker, row, column };
    animateCamera(cameraTargetRectPose(cell.getBoundingClientRect()));
  }

  function revealBattlefieldElement(element) {
    if (!battlefieldViewport.contains(element)) return;
    if (tacticalCamera && cameraTransition) return;
    const pose = cameraTransition?.target || camera;
    const target = cameraTargetRectPose(element.getBoundingClientRect(),false);
    if (Math.abs(target.x-pose.x)<0.001 && Math.abs(target.y-pose.y)<0.001) return;
    animateCamera(target);
  }

  function scrollBattlefieldPage(dx, dy) {
    const scroller = document.fullscreenElement || document.scrollingElement;
    scroller.scrollBy({ left: -dx, top: -dy, behavior: 'instant' });
  }

  function touchDragPoint(touches) {
    const first = touches[0];
    const second = touches[1] || first;
    return {
      x: (first.clientX + second.clientX) / 2,
      y: (first.clientY + second.clientY) / 2,
      span: Math.hypot(second.clientX - first.clientX, second.clientY - first.clientY),
    };
  }

  function endTouchDrag(event) {
    if (!touchDrag) return;
    if ((touchDrag.moved || touchDrag.twoFinger) && touchDrag.gesture !== 'page-pinch' && event.cancelable) event.preventDefault();
    if (event.touches.length === 0) touchDrag = null;
    else if (event.touches.length >= 2) Object.assign(touchDrag, touchDragPoint(event.touches));
  }

  function endCameraDrag(event) {
    if (cameraDrag?.id !== event.pointerId) return;
    suppressCameraClick = cameraDrag.moved;
    cameraDrag = null;
    dragSurface.classList.remove('is-grabbing');
  }

  function applyMapView() {
    const testing = isTestingMatch();
    board.toggleAttribute('data-testing', testing);
    board.toggleAttribute('data-top-collapsed', !testing && mapLayout.top);
    board.toggleAttribute('data-left-collapsed', !testing && mapLayout.left);
    board.toggleAttribute('data-map-focus', !testing && mapFocus);
    const top = document.querySelector('#toggle-top-panel'), left = document.querySelector('#toggle-left-panel'), focus = document.querySelector('#map-focus');
    top.setAttribute('aria-expanded', String(!mapLayout.top)); top.textContent = mapLayout.top ? 'Expand Top' : 'Collapse Top';
    left.setAttribute('aria-expanded', String(!mapLayout.left)); left.textContent = mapLayout.left ? 'Expand Left' : 'Collapse Left';
    focus.setAttribute('aria-pressed', String(mapFocus)); focus.textContent = mapFocus ? 'Exit Full-Screen Map' : 'Full-Screen Map';
    scheduleCameraMeasure();
  }

  function saveMapLayout() { if (!mapFocus) try { localStorage.setItem('tactica.map-layout.v1', JSON.stringify(mapLayout)); } catch {} }

  function closeInfo(except) { for (const wrapper of infoWrappers) if (wrapper !== except) { wrapper.removeAttribute('data-info-open'); wrapper.querySelector('button').setAttribute('aria-expanded','false'); } }
