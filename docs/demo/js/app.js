/* ============================================================
   app.js - 主应用控制器
   负责：文件树、标签页、运行流程、控制台、预览、库管理、设置、响应式
   ============================================================ */
(function () {
  'use strict';

  var openTabs = [];        // 已打开文件路径数组
  var currentFile = '';     // 当前文件路径
  var expandedFolders = {}; // 文件夹展开状态
  var dirtyFiles = {};      // 未保存标记

  var $ = function (id) { return document.getElementById(id); };

  // ============ 对话框 ============
  var dialogResolve = null;
  function showDialog(title, message, options) {
    options = options || {};
    return new Promise(function (resolve) {
      dialogResolve = resolve;
      $('dialog-title').textContent = title;
      $('dialog-message').textContent = message;
      $('dialog-input-wrap').style.display = options.input ? 'block' : 'none';
      $('dialog-input').value = options.defaultValue || '';
      $('dialog-ok').textContent = options.okText || '确定';
      $('dialog-cancel').style.display = options.noCancel ? 'none' : '';
      $('dialog-overlay').style.display = 'flex';
      if (options.input) setTimeout(function () { $('dialog-input').focus(); $('dialog-input').select(); }, 50);
    });
  }
  function closeDialog(result) {
    $('dialog-overlay').style.display = 'none';
    if (dialogResolve) { dialogResolve(result); dialogResolve = null; }
  }
  $('dialog-ok').addEventListener('click', function () {
    closeDialog($('dialog-input-wrap').style.display !== 'none' ? $('dialog-input').value : true);
  });
  $('dialog-cancel').addEventListener('click', function () { closeDialog(null); });
  $('dialog-overlay').addEventListener('click', function (e) {
    if (e.target === this) closeDialog(null);
  });

  function toast(msg) {
    $('status-msg').textContent = msg;
    setTimeout(function () { $('status-msg').textContent = ''; }, 3000);
  }

  // ============ 文件树渲染 ============
  function renderFileTree() {
    var container = $('file-tree');
    container.innerHTML = '';
    var children = FS.listChildren('');
    children.forEach(function (path) { renderTreeItem(container, path, 0); });
  }

  function renderTreeItem(container, path, depth) {
    var item = FS.get(path);
    if (!item) return;
    var isFolder = item.type === 'folder';
    var name = FS.getFileName(path);
    var el = document.createElement('div');
    el.className = 'tree-item' + (path === currentFile ? ' selected' : '');
    el.style.paddingLeft = (10 + depth * 16) + 'px';
    el.dataset.path = path;

    var arrow = isFolder ? '<span class="tree-arrow' + (expandedFolders[path] ? ' expanded' : '') + '">&#9654;</span>'
                         : '<span class="tree-arrow"></span>';
    var icon = isFolder
      ? '<span class="tree-icon folder-icon">' + (expandedFolders[path] ? '&#128193;' : '&#128193;') + '</span>'
      : '<span class="tree-icon file-icon">&#128196;</span>';
    el.innerHTML = arrow + icon + '<span class="tree-name">' + escapeHtml(name) + '</span>' +
                   '<span class="tree-menu" data-menu="' + escapeHtml(path) + '">&#8942;</span>';

    el.addEventListener('click', function (e) {
      if (e.target.classList.contains('tree-menu')) { showItemMenu(path, isFolder, e); return; }
      if (isFolder) {
        expandedFolders[path] = !expandedFolders[path];
        renderFileTree();
      } else {
        openFile(path);
      }
    });

    // 长按显示菜单（移动端）
    var longPressTimer;
    el.addEventListener('touchstart', function () {
      longPressTimer = setTimeout(function () { showItemMenu(path, isFolder, null); }, 600);
    });
    el.addEventListener('touchend', function () { clearTimeout(longPressTimer); });
    el.addEventListener('touchmove', function () { clearTimeout(longPressTimer); });

    container.appendChild(el);

    if (isFolder && expandedFolders[path]) {
      var childContainer = document.createElement('div');
      childContainer.className = 'tree-children expanded';
      var children = FS.listChildren(path);
      children.forEach(function (child) { renderTreeItem(childContainer, child, depth + 1); });
      container.appendChild(childContainer);
    }
  }

  function showItemMenu(path, isFolder, event) {
    var options = isFolder
      ? ['新建文件', '新建文件夹', '重命名', '删除']
      : ['重命名', '复制路径', '下载文件', '删除'];
    showDialog(FS.getFileName(path), '选择操作：', { okText: '取消' }).then(function () {});
    // 简易操作菜单：用 prompt 式对话框实现
    var menuHtml = options.map(function (o, i) { return (i + 1) + '. ' + o; }).join('\n');
    var choice = window.prompt('文件操作:\n' + menuHtml + '\n\n输入序号:', '');
    if (!choice) return;
    var idx = parseInt(choice, 10) - 1;
    if (isNaN(idx) || idx < 0 || idx >= options.length) return;
    var action = options[idx];

    if (action === '新建文件') {
      showDialog('新建文件', '输入文件名:', { input: true, defaultValue: 'new_file.py' }).then(function (name) {
        if (!name) return;
        var newPath = path + '/' + name.trim();
        if (FS.exists(newPath)) { toast('文件已存在'); return; }
        FS.createFile(newPath, '# -*- coding: utf-8 -*-\n\n');
        expandedFolders[path] = true;
        renderFileTree(); openFile(newPath);
      });
    } else if (action === '新建文件夹') {
      showDialog('新建文件夹', '输入文件夹名:', { input: true, defaultValue: 'new_folder' }).then(function (name) {
        if (!name) return;
        FS.createFolder(path + '/' + name.trim());
        expandedFolders[path] = true;
        renderFileTree();
      });
    } else if (action === '重命名') {
      showDialog('重命名', '输入新名称:', { input: true, defaultValue: FS.getFileName(path) }).then(function (name) {
        if (!name) return;
        var parent = path.indexOf('/') >= 0 ? path.slice(0, path.lastIndexOf('/')) : '';
        var newPath = parent ? parent + '/' + name.trim() : name.trim();
        if (FS.renameItem(path, newPath)) {
          var idx = openTabs.indexOf(path);
          if (idx >= 0) openTabs[idx] = newPath;
          if (currentFile === path) currentFile = newPath;
          renderFileTree(); renderTabs();
          if (currentFile === newPath) Editor.setContent(FS.readFile(newPath) || '', newPath);
          toast('重命名成功');
        } else toast('重命名失败：名称已存在');
      });
    } else if (action === '删除') {
      showDialog('确认删除', '确定要删除 "' + FS.getFileName(path) + '" 吗？此操作不可撤销。').then(function (ok) {
        if (!ok) return;
        FS.deleteItem(path);
        openTabs = openTabs.filter(function (p) { return p !== path && p.indexOf(path + '/') !== 0; });
        if (currentFile.indexOf(path) === 0) { currentFile = ''; Editor.setContent(''); }
        renderFileTree(); renderTabs(); toast('已删除');
      });
    } else if (action === '复制路径') {
      copyToClipboard(path);
      toast('路径已复制');
    } else if (action === '下载文件') {
      downloadFile(path, FS.readFile(path) || '');
    }
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  // ============ 标签页 ============
  function renderTabs() {
    var bar = $('tab-bar');
    bar.innerHTML = '';
    openTabs.forEach(function (path) {
      var tab = document.createElement('div');
      tab.className = 'tab' + (path === currentFile ? ' active' : '');
      tab.innerHTML = '<span class="tab-name">' + escapeHtml(FS.getFileName(path)) + '</span>' +
        (dirtyFiles[path] ? '<span class="tab-dirty">&#9679;</span>' : '') +
        '<span class="tab-close" data-path="' + escapeHtml(path) + '">&#10005;</span>';
      tab.addEventListener('click', function (e) {
        if (e.target.classList.contains('tab-close')) {
          e.stopPropagation();
          closeTab(path);
        } else {
          switchTab(path);
        }
      });
      bar.appendChild(tab);
    });
  }

  function openFile(path) {
    if (!FS.isFile(path)) return;
    if (openTabs.indexOf(path) === -1) openTabs.push(path);
    currentFile = path;
    FS.setActiveFile(path);
    FS.addRecentFile(path);
    Editor.setContent(FS.readFile(path) || '', path);
    renderTabs();
    renderFileTree();
    updateStatusFile();
    closeDrawersOnMobile();
  }

  function switchTab(path) {
    if (dirtyFiles[currentFile]) saveFile(false);
    currentFile = path;
    FS.setActiveFile(path);
    Editor.setContent(FS.readFile(path) || '', path);
    renderTabs(); renderFileTree(); updateStatusFile();
  }

  function closeTab(path) {
    if (dirtyFiles[path]) saveFile(false);
    var idx = openTabs.indexOf(path);
    if (idx >= 0) openTabs.splice(idx, 1);
    if (currentFile === path) {
      currentFile = openTabs.length ? openTabs[Math.max(0, idx - 1)] : '';
      Editor.setContent(currentFile ? (FS.readFile(currentFile) || '') : '');
    }
    renderTabs(); renderFileTree(); updateStatusFile();
  }

  function saveFile(showMsg) {
    if (!currentFile) { showDialog('保存文件', '当前没有打开的文件', { noCancel: true }); return; }
    FS.writeFile(currentFile, Editor.getContent());
    dirtyFiles[currentFile] = false;
    renderTabs();
    if (showMsg !== false) toast('已保存: ' + FS.getFileName(currentFile));
    // 通知 Android 端备份
    callAndroid('saveFile', currentFile, Editor.getContent());
  }

  function updateStatusFile() {
    $('status-file').textContent = currentFile ? FS.getFileName(currentFile) : '未打开文件';
  }

  // ============ 控制台输出 ============
  function appendOutput(type, text) {
    var out = $('console-output');
    var line = document.createElement('div');
    line.className = 'console-line ' + type;
    line.textContent = text;
    out.appendChild(line);
    out.scrollTop = out.scrollHeight;
  }

  function clearOutput() { $('console-output').innerHTML = ''; }

  // ============ 预览 ============
  function handlePreview(action, data) {
    if (action === 'clear') {
      $('preview-canvas').innerHTML = '<div class="preview-placeholder">运行包含 matplotlib / turtle / PIL 的代码后，图形将在此处显示</div>';
      $('preview-status').textContent = '等待图形输出…';
      return;
    }
    if (action === 'image') {
      $('preview-canvas').innerHTML = '<img src="data:image/png;base64,' + data + '" alt="图形输出">';
      $('preview-status').textContent = '图形已生成';
      // 切换到预览标签
      switchOutputTab('preview');
    }
  }

  // ============ 运行代码 ============
  var isRunning = false;
  async function runCode() {
    if (isRunning) { toast('代码正在运行中'); return; }
    if (!currentFile) { toast('请先打开一个 .py 文件'); return; }
    var code = Editor.getContent();
    if (!code.trim()) { toast('代码为空'); return; }

    // 保存未保存的修改
    if (dirtyFiles[currentFile]) saveFile(false);

    isRunning = true;
    $('btn-run').style.display = 'none';
    $('btn-stop').style.display = 'inline-flex';
    clearOutput();
    switchOutputTab('console');
    appendOutput('info', '='.repeat(40) + '\n');

    var result = await PyRuntime.run(code, { filename: FS.getFileName(currentFile) });

    isRunning = false;
    $('btn-run').style.display = 'inline-flex';
    $('btn-stop').style.display = 'none';

    if (!result.success && result.error) {
      appendOutput('stderr', '[异常] ' + result.error + '\n');
    }
  }

  function stopCode() {
    PyRuntime.stop();
    appendOutput('stderr', '[已中断执行]\n');
    isRunning = false;
    $('btn-run').style.display = 'inline-flex';
    $('btn-stop').style.display = 'none';
  }

  // ============ 输出面板标签 ============
  function switchOutputTab(tab) {
    document.querySelectorAll('.output-tab').forEach(function (b) {
      b.classList.toggle('active', b.dataset.tab === tab);
    });
    document.querySelectorAll('.output-content').forEach(function (c) {
      c.classList.toggle('active', c.id === 'tab-' + tab);
    });
    if (tab === 'packages') renderPackages();
  }

  function renderPackages() {
    var list = $('package-list');
    list.innerHTML = '';
    var query = ($('package-search').value || '').toLowerCase();
    PyRuntime.getPackages().forEach(function (pkg) {
      if (query && pkg.name.toLowerCase().indexOf(query) === -1 && pkg.desc.indexOf(query) === -1) return;
      var item = document.createElement('div');
      item.className = 'package-item';
      item.innerHTML = '<span class="pkg-name">' + escapeHtml(pkg.name) + '</span>' +
        '<span class="pkg-status ' + (pkg.loaded ? 'pkg-loaded' : 'pkg-available') + '">' +
        (pkg.loaded ? '已加载' : (pkg.builtin ? '内置' : '可加载')) + '</span>';
      item.title = pkg.desc;
      item.addEventListener('click', function () {
        if (!pkg.loaded) {
          $('package-search').value = pkg.name;
          loadPackageFromInput();
        } else {
          toast(pkg.name + ' 已加载');
        }
      });
      list.appendChild(item);
    });
    var ver = PyRuntime.getVersion();
    $('package-status').textContent = 'Python ' + (ver || '?') + ' · 已加载 ' +
      Object.keys(PyRuntime.getPackages().filter(function (p) { return p.loaded; })).length + ' 个扩展库';
  }

  async function loadPackageFromInput() {
    var name = $('package-search').value.trim();
    if (!name) return;
    await PyRuntime.loadPackage(name);
    renderPackages();
  }

  // ============ 抽屉菜单 ============
  function openDrawer() { $('drawer').style.display = 'flex'; $('drawer-overlay').style.display = 'block'; }
  function closeDrawer() { $('drawer').style.display = 'none'; $('drawer-overlay').style.display = 'none'; }

  function closeDrawersOnMobile() {
    if (window.innerWidth <= 760) {
      $('sidebar').classList.remove('open');
      $('output-panel').classList.remove('open');
      updateMobileTabs();
    }
  }

  function updateMobileTabs() {
    var mt = $('mobile-tabs');
    if (!mt) return;
    var sidebarOpen = $('sidebar').classList.contains('open');
    var outputOpen = $('output-panel').classList.contains('open');
    mt.children[0].classList.toggle('active', sidebarOpen);
    mt.children[1].classList.toggle('active', false);
    mt.children[2].classList.toggle('active', outputOpen);
  }

  // ============ Android JS 桥接 ============
  function callAndroid(method) {
    try {
      if (window.Android && typeof window.Android[method] === 'function') {
        window.Android[method].apply(window.Android, Array.prototype.slice.call(arguments, 1));
      }
    } catch (e) { /* 浏览器环境忽略 */ }
  }

  function copyToClipboard(text) {
    if (navigator.clipboard) navigator.clipboard.writeText(text).catch(function () {});
    else {
      var ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(ta);
    }
    callAndroid('copyToClipboard', text);
  }

  function downloadFile(filename, content) {
    var blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    callAndroid('downloadFile', filename, content);
  }

  // ============ 初始化 ============
  async function init() {
    // 设置运行时回调
    PyRuntime.setCallbacks({
      output: appendOutput,
      status: function (msg) { $('loading-detail').textContent = msg; $('status-python').textContent = msg; },
      preview: handlePreview
    });

    // 初始化编辑器
    Editor.init('code-editor', {
      change: function (cm) {
        if (currentFile) {
          dirtyFiles[currentFile] = true;
          renderTabs();
          // 实时语法检测（防抖）
          clearTimeout(window._lintTimer);
          window._lintTimer = setTimeout(async function () {
            if (!$('opt-lint').checked) return;
            var err = await PyRuntime.checkSyntax(cm.getValue());
            var bar = $('error-bar');
            if (err && err !== 'OK') {
              bar.style.display = 'block';
              bar.textContent = '语法错误: ' + err;
            } else {
              bar.style.display = 'none';
            }
          }, 800);
        }
      },
      cursor: function (cm) {
        var c = Editor.getCursor();
        $('status-cursor').textContent = '行 ' + c.line + ', 列 ' + c.ch;
      },
      run: runCode,
      save: function () { saveFile(true); }
    });

    // 打开文件：优先上次打开的，否则 main.py
    var lastFile = FS.getActiveFile();
    var initial = (lastFile && FS.isFile(lastFile)) ? lastFile :
                  (FS.isFile('main.py') ? 'main.py' : FS.listChildren('').filter(function (p) { return FS.isFile(p); })[0]);
    if (initial) openFile(initial);

    renderFileTree();

    // 初始化 Python 运行时
    try {
      await PyRuntime.init();
      $('status-python').textContent = 'Python ' + PyRuntime.getVersion();
      appendOutput('result', 'Python ' + PyRuntime.getVersion() + ' 运行时就绪\n');
      appendOutput('info', '提示: 输入代码时会自动弹出补全框；按 Ctrl+Enter 运行；Ctrl+S 保存\n');
    } catch (e) {
      appendOutput('stderr', 'Python 运行时加载失败: ' + e.message + '\n');
    }

    // 隐藏加载遮罩
    $('loading-overlay').style.opacity = '0';
    setTimeout(function () { $('loading-overlay').style.display = 'none'; }, 300);

    callAndroid('ideReady');
  }

  // ============ 事件绑定 ============
  function bindEvents() {
    $('btn-run').addEventListener('click', runCode);
    $('btn-stop').addEventListener('click', stopCode);
    $('btn-save').addEventListener('click', function () { saveFile(true); });
    $('btn-new').addEventListener('click', function () {
      showDialog('新建文件', '输入文件名 (如 test.py):', { input: true, defaultValue: 'untitled.py' }).then(function (name) {
        if (!name) return;
        name = name.trim();
        if (!/\.py$/i.test(name)) name += '.py';
        if (FS.exists(name)) { toast('文件已存在'); return; }
        FS.createFile(name, '# -*- coding: utf-8 -*-\n\n');
        renderFileTree(); openFile(name); toast('已创建 ' + name);
      });
    });
    $('btn-open').addEventListener('click', function () {
      var files = [];
      Object.keys(FS.getRecentFiles()).forEach(function () {});
      FS.getRecentFiles().forEach(function (p) { if (FS.isFile(p)) files.push(p); });
      FS.listChildren('').forEach(function (p) { if (FS.isFile(p) && files.indexOf(p) === -1) files.push(p); });
      var msg = files.length ? '选择要打开的文件（输入序号）:\n' +
        files.map(function (f, i) { return (i + 1) + '. ' + f; }).join('\n') : '没有可打开的文件';
      var choice = window.prompt(msg, '');
      if (!choice) return;
      var idx = parseInt(choice, 10) - 1;
      if (files[idx]) openFile(files[idx]);
    });
    $('btn-menu').addEventListener('click', openDrawer);
    $('drawer-overlay').addEventListener('click', closeDrawer);
    $('btn-more').addEventListener('click', openDrawer);

    $('btn-newfile').addEventListener('click', function () {
      showDialog('新建文件', '输入文件名:', { input: true, defaultValue: 'new_file.py' }).then(function (name) {
        if (!name) return;
        if (!/\.py$/i.test(name)) name += '.py';
        if (FS.exists(name)) { toast('文件已存在'); return; }
        FS.createFile(name, '# -*- coding: utf-8 -*-\n\n');
        renderFileTree(); openFile(name);
      });
    });
    $('btn-newfolder').addEventListener('click', function () {
      showDialog('新建文件夹', '输入文件夹名:', { input: true, defaultValue: 'new_folder' }).then(function (name) {
        if (!name) return;
        if (FS.exists(name)) { toast('已存在'); return; }
        FS.createFolder(name); renderFileTree();
      });
    });
    $('btn-refresh').addEventListener('click', function () { renderFileTree(); toast('已刷新'); });
    $('btn-import').addEventListener('click', function () {
      var text = window.prompt('粘贴要导入的 Python 代码，或项目 JSON:', '');
      if (!text) return;
      var name = window.prompt('保存为文件名:', 'imported.py') || 'imported.py';
      if (FS.exists(name)) { toast('文件已存在'); return; }
      FS.createFile(name, text); renderFileTree(); openFile(name); toast('导入成功');
    });
    $('btn-export').addEventListener('click', function () {
      var json = FS.exportProject();
      downloadFile('codeforge-project.json', json);
      toast('项目已导出');
    });

    // 输出面板标签
    document.querySelectorAll('.output-tab').forEach(function (btn) {
      btn.addEventListener('click', function () { switchOutputTab(btn.dataset.tab); });
    });
    $('btn-clear-output').addEventListener('click', clearOutput);
    $('btn-preview-refresh').addEventListener('click', function () {
      if (PyRuntime.isReady()) {
        toast('重新运行代码以刷新预览');
      }
    });
    $('btn-load-package').addEventListener('click', loadPackageFromInput);
    $('package-search').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') loadPackageFromInput();
      if (e.key === 'input') renderPackages();
    });
    $('package-search').addEventListener('input', renderPackages);

    // REPL
    $('console-input').addEventListener('keydown', async function (e) {
      if (e.key === 'Enter') {
        var line = this.value;
        this.value = '';
        appendOutput('result', '>>> ' + line);
        await PyRuntime.repl(line);
      }
    });

    // 设置
    document.querySelectorAll('.theme-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        document.querySelectorAll('.theme-btn').forEach(function (b) { b.classList.remove('active'); });
        btn.classList.add('active');
        document.body.classList.toggle('theme-light', btn.dataset.theme === 'light');
        Editor.refresh();
        callAndroid('setTheme', btn.dataset.theme);
      });
    });
    $('opt-autocomplete').addEventListener('change', function () { Editor.setOption('autocomplete', this.checked); });
    $('opt-lint').addEventListener('change', function () { Editor.setOption('lint', this.checked); });
    $('opt-closebrackets').addEventListener('change', function () { Editor.setOption('closeBrackets', this.checked); });
    $('opt-linewrap').addEventListener('change', function () { Editor.setOption('lineWrap', this.checked); });
    $('opt-fontsize').addEventListener('input', function () { Editor.setFontSize(parseInt(this.value, 10)); });

    // 分隔条拖拽
    setupSplitter('splitter-1', 'sidebar', 1);
    setupSplitter('splitter-2', 'output-panel', -1);

    // 移动端标签切换
    setupMobileTabs();

    // Android 返回键
    window.handleBack = function () {
      if ($('drawer-overlay').style.display !== 'none') { closeDrawer(); return true; }
      if ($('dialog-overlay').style.display !== 'none') { closeDialog(null); return true; }
      if (window.innerWidth <= 760 && ($('sidebar').classList.contains('open') || $('output-panel').classList.contains('open'))) {
        closeDrawersOnMobile(); return true;
      }
      return false;
    };
  }

  function setupSplitter(id, panelId, direction) {
    var splitter = $(id);
    var panel = $(panelId);
    var dragging = false, startX = 0, startW = 0;
    splitter.addEventListener('touchstart', start);
    splitter.addEventListener('mousedown', start);
    function start(e) {
      if (window.innerWidth <= 760) return;
      dragging = true;
      startX = e.touches ? e.touches[0].clientX : e.clientX;
      startW = panel.offsetWidth;
      splitter.classList.add('dragging');
      document.addEventListener('touchmove', move);
      document.addEventListener('mousemove', move);
      document.addEventListener('touchend', end);
      document.addEventListener('mouseup', end);
      e.preventDefault();
    }
    function move(e) {
      if (!dragging) return;
      var x = e.touches ? e.touches[0].clientX : e.clientX;
      var delta = (x - startX) * direction;
      var newW = Math.max(120, Math.min(500, startW + delta));
      panel.style.width = newW + 'px';
      Editor.refresh();
    }
    function end() {
      dragging = false;
      splitter.classList.remove('dragging');
      document.removeEventListener('touchmove', move);
      document.removeEventListener('mousemove', move);
      document.removeEventListener('touchend', end);
      document.removeEventListener('mouseup', end);
    }
  }

  function setupMobileTabs() {
    var bar = document.createElement('div');
    bar.id = 'mobile-tabs';
    bar.innerHTML = '<button class="active">&#128193; 文件</button><button>&#9000; 编辑</button><button>&#9654; 输出</button>';
    $('main-container').insertBefore(bar, $('editor-area'));
    bar.children[0].addEventListener('click', function () {
      $('sidebar').classList.toggle('open'); $('output-panel').classList.remove('open'); updateMobileTabs();
    });
    bar.children[1].addEventListener('click', function () { closeDrawersOnMobile(); });
    bar.children[2].addEventListener('click', function () {
      $('output-panel').classList.toggle('open'); $('sidebar').classList.remove('open'); updateMobileTabs();
    });
  }

  // 供 Android 调用的外部接口
  window.CodeForge = {
    openFile: function (path, content) {
      if (content !== undefined) FS.writeFile(path, content);
      renderFileTree(); openFile(path);
    },
    runCode: runCode,
    saveFile: saveFile,
    getContent: function () { return Editor.getContent(); },
    getCurrentFile: function () { return currentFile; }
  };

  bindEvents();
  init();
})();
