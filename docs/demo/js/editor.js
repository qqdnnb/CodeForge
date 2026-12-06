/* ============================================================
   editor.js - CodeMirror 编辑器封装
   核心：代码补全（输入 i 弹出 if/import/in…）、语法高亮、实时检测
   ============================================================ */
(function (global) {
  'use strict';

  var editor = null;
  var changeCallback = null;
  var cursorCallback = null;
  var lintTimer = null;
  var options = {
    autocomplete: true,
    lint: true,
    closeBrackets: true,
    lineWrap: false,
    fontSize: 14
  };

  // ============ Python 补全词库 ============
  // 每个条目: [显示文本, 插入文本, 类型标签]
  var KEYWORDS = [
    ['and', 'and', 'keyword'], ['as', 'as', 'keyword'], ['assert', 'assert', 'keyword'],
    ['async', 'async', 'keyword'], ['await', 'await', 'keyword'], ['break', 'break', 'keyword'],
    ['class', 'class', 'keyword'], ['continue', 'continue', 'keyword'], ['def', 'def', 'keyword'],
    ['del', 'del', 'keyword'], ['elif', 'elif', 'keyword'], ['else', 'else', 'keyword'],
    ['except', 'except', 'keyword'], ['False', 'False', 'keyword'], ['finally', 'finally', 'keyword'],
    ['for', 'for', 'keyword'], ['from', 'from', 'keyword'], ['global', 'global', 'keyword'],
    ['if', 'if', 'keyword'], ['import', 'import', 'keyword'], ['in', 'in', 'keyword'],
    ['is', 'is', 'keyword'], ['lambda', 'lambda', 'keyword'], ['None', 'None', 'keyword'],
    ['nonlocal', 'nonlocal', 'keyword'], ['not', 'not', 'keyword'], ['or', 'or', 'keyword'],
    ['pass', 'pass', 'keyword'], ['raise', 'raise', 'keyword'], ['return', 'return', 'keyword'],
    ['True', 'True', 'keyword'], ['try', 'try', 'keyword'], ['while', 'while', 'keyword'],
    ['with', 'with', 'keyword'], ['yield', 'yield', 'keyword'], ['match', 'match', 'keyword'],
    ['case', 'case', 'keyword']
  ];

  var BUILTINS = [
    ['abs', 'abs(', 'builtin'], ['all', 'all(', 'builtin'], ['any', 'any(', 'builtin'],
    ['bin', 'bin(', 'builtin'], ['bool', 'bool(', 'builtin'], ['bytes', 'bytes(', 'builtin'],
    ['callable', 'callable(', 'builtin'], ['chr', 'chr(', 'builtin'], ['dict', 'dict(', 'builtin'],
    ['dir', 'dir(', 'builtin'], ['enumerate', 'enumerate(', 'builtin'], ['eval', 'eval(', 'builtin'],
    ['exec', 'exec(', 'builtin'], ['filter', 'filter(', 'builtin'], ['float', 'float(', 'builtin'],
    ['format', 'format(', 'builtin'], ['frozenset', 'frozenset(', 'builtin'], ['getattr', 'getattr(', 'builtin'],
    ['hasattr', 'hasattr(', 'builtin'], ['hash', 'hash(', 'builtin'], ['help', 'help(', 'builtin'],
    ['hex', 'hex(', 'builtin'], ['id', 'id(', 'builtin'], ['input', 'input(', 'builtin'],
    ['int', 'int(', 'builtin'], ['isinstance', 'isinstance(', 'builtin'], ['issubclass', 'issubclass(', 'builtin'],
    ['iter', 'iter(', 'builtin'], ['len', 'len(', 'builtin'], ['list', 'list(', 'builtin'],
    ['map', 'map(', 'builtin'], ['max', 'max(', 'builtin'], ['min', 'min(', 'builtin'],
    ['next', 'next(', 'builtin'], ['object', 'object(', 'builtin'], ['oct', 'oct(', 'builtin'],
    ['open', 'open(', 'builtin'], ['ord', 'ord(', 'builtin'], ['pow', 'pow(', 'builtin'],
    ['print', 'print(', 'builtin'], ['range', 'range(', 'builtin'], ['repr', 'repr(', 'builtin'],
    ['reversed', 'reversed(', 'builtin'], ['round', 'round(', 'builtin'], ['set', 'set(', 'builtin'],
    ['setattr', 'setattr(', 'builtin'], ['slice', 'slice(', 'builtin'], ['sorted', 'sorted(', 'builtin'],
    ['str', 'str(', 'builtin'], ['sum', 'sum(', 'builtin'], ['super', 'super(', 'builtin'],
    ['tuple', 'tuple(', 'builtin'], ['type', 'type(', 'builtin'], ['vars', 'vars(', 'builtin'],
    ['zip', 'zip(', 'builtin'], ['__name__', '__name__', 'builtin'], ['__init__', '__init__', 'builtin']
  ];

  var SNIPPETS = [
    ['if __name__ == "__main__":', 'if __name__ == "__main__":\n    ', 'snippet'],
    ['for i in range():', 'for i in range(${1:10}):\n    ${2:pass}', 'snippet'],
    ['def func():', 'def ${1:name}(${2}):\n    ${3:pass}', 'snippet'],
    ['class Name:', 'class ${1:Name}:\n    def __init__(self):\n        ${2:pass}', 'snippet'],
    ['try/except', 'try:\n    ${1:pass}\nexcept ${2:Exception} as e:\n    ${3:pass}', 'snippet'],
    ['with open():', 'with open(${1:"file.txt"}, ${2:"r"}) as f:\n    ${3:pass}', 'snippet'],
    ['list comprehension', '[${1:x} for ${1:x} in ${2:iterable}]', 'snippet'],
    ['f-string', 'f"${1:text}{${2:var}}"', 'snippet']
  ];

  var MODULES = [
    ['math', 'math', 'module'], ['random', 'random', 'module'], ['json', 'json', 'module'],
    ['os', 'os', 'module'], ['sys', 'sys', 'module'], ['re', 're', 'module'],
    ['datetime', 'datetime', 'module'], ['collections', 'collections', 'module'],
    ['itertools', 'itertools', 'module'], ['functools', 'functools', 'module'],
    ['numpy', 'numpy', 'module'], ['matplotlib.pyplot', 'matplotlib.pyplot', 'module'],
    ['pandas', 'pandas', 'module'], ['PIL', 'PIL', 'module'], ['time', 'time', 'module']
  ];

  var ALL_WORDS = KEYWORDS.concat(BUILTINS).concat(MODULES).concat(SNIPPETS);

  /** 收集当前文档中已定义的变量名、函数名（简单正则） */
  function collectLocalWords(cm) {
    var text = cm.getValue();
    var words = {};
    var re = /(?:def|class)\s+([A-Za-z_]\w*)|([A-Za-z_]\w*)\s*=/g;
    var m;
    while ((m = re.exec(text)) !== null) {
      var w = m[1] || m[2];
      if (w && w.length > 1) words[w] = true;
    }
    return Object.keys(words).map(function (w) { return [w, w, 'local']; });
  }

  /** 自定义补全函数 —— 输入 i 时弹出 if/import/in/input/int/is 等 */
  function pythonHint(cm, options) {
    var cursor = cm.getCursor();
    var line = cm.getLine(cursor.line);
    var start = cursor.ch;
    while (start > 0 && /[\w]/.test(line.charAt(start - 1))) start--;
    var word = line.slice(start, cursor.ch);

    // 至少输入 1 个字符才提示；也支持 Ctrl+Space 强制触发空词提示
    if (!word && !(options && options.force)) return null;

    var lower = word.toLowerCase();
    var localWords = collectLocalWords(cm);
    var pool = ALL_WORDS.concat(localWords);

    var matches = pool.filter(function (item) {
      if (!word) return true;
      return item[0].toLowerCase().indexOf(lower) === 0;
    });

    // 去重
    var seen = {}, unique = [];
    matches.forEach(function (item) {
      var key = item[0] + '|' + item[2];
      if (!seen[key]) { seen[key] = true; unique.push(item); }
    });

    // 类型排序：keyword 优先，然后 builtin、snippet、module、local
    var order = { keyword: 0, builtin: 1, snippet: 2, module: 3, local: 4 };
    unique.sort(function (a, b) {
      var oa = order[a[2]] || 5, ob = order[b[2]] || 5;
      if (oa !== ob) return oa - ob;
      return a[0].localeCompare(b[0]);
    });

    return {
      list: unique.slice(0, 40).map(function (item) {
        return {
          text: item[1],
          displayText: item[0],
          className: 'hint-' + item[2],
          typeLabel: item[2] === 'keyword' ? '关键字'
                   : item[2] === 'builtin' ? '函数'
                   : item[2] === 'snippet' ? '代码段'
                   : item[2] === 'module' ? '模块' : '变量',
          _type: item[2],
          render: function (elt) {
            elt.innerHTML = '<span>' + escapeHtml(item[0]) + '</span><span class="hint-type">' +
              (item[2] === 'keyword' ? '关键字' : item[2] === 'builtin' ? '函数' :
               item[2] === 'snippet' ? '代码段' : item[2] === 'module' ? '模块' : '变量') + '</span>';
          }
        };
      }),
      from: CodeMirror.Pos(cursor.line, start),
      to: cursor
    };
  }

  function escapeHtml(s) {
    return s.replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  /** 简单的 Python 语法实时检测（不依赖后端） */
  function basicLint(text) {
    var problems = [];
    var lines = text.split('\n');
    var openBrackets = [];
    var bracketPairs = { ')': '(', ']': '[', '}': '{' };
    var inString = null;

    lines.forEach(function (line, i) {
      for (var j = 0; j < line.length; j++) {
        var ch = line[j];
        var prev = j > 0 ? line[j - 1] : '';
        if (inString) {
          if (ch === inString && prev !== '\\') inString = null;
          continue;
        }
        if (ch === '"' || ch === "'") { inString = ch; continue; }
        if (ch === '#') break;
        if (ch === '(' || ch === '[' || ch === '{') openBrackets.push({ ch: ch, line: i + 1 });
        if (ch === ')' || ch === ']' || ch === '}') {
          var last = openBrackets.pop();
          if (!last || last.ch !== bracketPairs[ch]) {
            problems.push({ line: i, ch: j, severity: 'error', message: '括号不匹配: ' + ch });
          }
        }
      }
    });
    openBrackets.forEach(function (b) {
      problems.push({ line: b.line - 1, ch: 0, severity: 'error', message: '括号未闭合: ' + b.ch });
    });

    // 检查冒号后缺缩进（简单检测）
    lines.forEach(function (line, i) {
      var trimmed = line.trim();
      if (/^(if|for|while|def|class|try|except|else|elif|finally|with)\b.*:\s*$/.test(trimmed)) {
        if (i + 1 < lines.length && lines[i + 1].trim() &&
            lines[i + 1].length <= line.length && !lines[i + 1].trim().startsWith('#')) {
          // 可能缺缩进，但对单行块宽容处理
        }
      }
    });

    return problems;
  }

  function init(elementId, callbacks) {
    callbacks = callbacks || {};
    changeCallback = callbacks.change || null;
    cursorCallback = callbacks.cursor || null;

    editor = CodeMirror.fromTextArea(document.getElementById(elementId), {
      mode: { name: 'python', version: 3 },
      theme: 'default',
      lineNumbers: true,
      indentUnit: 4,
      tabSize: 4,
      indentWithTabs: false,
      electricChars: true,
      matchBrackets: true,
      autoCloseBrackets: options.closeBrackets,
      styleActiveLine: true,
      foldGutter: true,
      gutters: ['CodeMirror-linenumbers', 'CodeMirror-foldgutter', 'CodeMirror-lint-markers'],
      lint: options.lint ? {
        getAnnotations: function (text) { return basicLint(text); },
        async: false
      } : false,
      hintOptions: { hint: pythonHint, completeSingle: false },
      extraKeys: {
        'Ctrl-Space': function (cm) {
          cm.showHint({ hint: pythonHint, completeSingle: false, force: true });
        },
        'Ctrl-Enter': function (cm) { if (callbacks.run) callbacks.run(); },
        'Cmd-Enter': function (cm) { if (callbacks.run) callbacks.run(); },
        'Ctrl-S': function (cm) { if (callbacks.save) { callbacks.save(); return true; } },
        'Cmd-S': function (cm) { if (callbacks.save) { callbacks.save(); return true; } },
        'Tab': function (cm) {
          if (cm.somethingSelected()) cm.indentSelection('add');
          else cm.replaceSelection('    ', 'end');
        },
        'Shift-Tab': function (cm) { cm.indentSelection('subtract'); }
      }
    });

    // 输入时自动触发补全（用户强调的核心功能）
    editor.on('change', function (cm, change) {
      if (options.autocomplete && change.origin === '+input') {
        var text = change.text.join('');
        if (/^[a-zA-Z_]$/.test(text.charAt(text.length - 1)) || /^[a-zA-Z_]$/.test(text)) {
          clearTimeout(cm._hintTimer);
          cm._hintTimer = setTimeout(function () {
            if (!cm.state.completionActive) {
              cm.showHint({ hint: pythonHint, completeSingle: false });
            }
          }, 120);
        }
      }
      if (changeCallback) changeCallback(cm);
    });

    editor.on('cursorActivity', function (cm) {
      if (cursorCallback) cursorCallback(cm);
    });

    setFontSize(options.fontSize);
    return editor;
  }

  function setContent(content, filename) {
    if (!editor) return;
    editor.setValue(content || '');
    editor.setCursor({ line: 0, ch: 0 });
    editor.scrollTo(0, 0);
    editor.focus();
  }

  function getContent() { return editor ? editor.getValue() : ''; }
  function focus() { if (editor) editor.focus(); }
  function refresh() { if (editor) editor.refresh(); }

  function setFontSize(size) {
    options.fontSize = size;
    if (editor) {
      editor.getWrapperElement().style.fontSize = size + 'px';
      editor.refresh();
    }
  }

  function setOption(name, value) {
    options[name] = value;
    if (!editor) return;
    if (name === 'lineWrap') editor.setOption('lineWrap', value);
    if (name === 'lint') editor.setOption('lint', value ? {
      getAnnotations: function (text) { return basicLint(text); }, async: false
    } : false);
    if (name === 'closeBrackets') editor.setOption('autoCloseBrackets', value);
  }

  function getCursor() {
    if (!editor) return { line: 1, ch: 1 };
    var c = editor.getCursor();
    return { line: c.line + 1, ch: c.ch + 1 };
  }

  function insertText(text) {
    if (editor) editor.replaceSelection(text);
  }

  global.Editor = {
    init: init,
    setContent: setContent,
    getContent: getContent,
    focus: focus,
    refresh: refresh,
    setFontSize: setFontSize,
    setOption: setOption,
    getCursor: getCursor,
    insertText: insertText,
    getEditor: function () { return editor; }
  };
})(window);
