/* ============================================================
   python.js - Pyodide Python 运行时封装
   负责：初始化、执行代码、捕获输出、REPL、图形预览、库管理
   ============================================================ */
(function (global) {
  'use strict';

  var pyodide = null;
  var ready = false;
  var running = false;
  var outputCallback = null;
  var statusCallback = null;
  var previewCallback = null;
  var interruptBuffer = null;

  // 常用 Python 库及其 Pyodide 包名
  var PACKAGES = [
    { name: 'numpy', desc: '数值计算', builtin: true },
    { name: 'matplotlib', desc: '绘图库', builtin: false },
    { name: 'pandas', desc: '数据分析', builtin: false },
    { name: 'PIL', desc: '图像处理 (Pillow)', builtin: false },
    { name: 'scipy', desc: '科学计算', builtin: false },
    { name: 'sympy', desc: '符号数学', builtin: false },
    { name: 'networkx', desc: '图论', builtin: false },
    { name: 'sklearn', desc: '机器学习', builtin: false },
    { name: 'sqlite3', desc: 'SQLite 数据库', builtin: true },
    { name: 'json', desc: 'JSON 处理', builtin: true },
    { name: 're', desc: '正则表达式', builtin: true },
    { name: 'random', desc: '随机数', builtin: true },
    { name: 'math', desc: '数学函数', builtin: true },
    { name: 'datetime', desc: '日期时间', builtin: true },
    { name: 'collections', desc: '容器数据类型', builtin: true },
    { name: 'itertools', desc: '迭代器工具', builtin: true },
    { name: 'functools', desc: '函数式工具', builtin: true },
    { name: 'statistics', desc: '统计', builtin: true },
    { name: 'decimal', desc: '十进制运算', builtin: true },
    { name: 'fractions', desc: '分数', builtin: true },
    { name: 'turtle', desc: '海龟绘图', builtin: false },
    { name: 'csv', desc: 'CSV 处理', builtin: true },
    { name: 'hashlib', desc: '哈希算法', builtin: true },
    { name: 'html', desc: 'HTML 处理', builtin: true },
    { name: 'urllib', desc: 'URL 处理', builtin: true }
  ];

  var loadedPackages = {};

  function setCallbacks(callbacks) {
    if (callbacks.output) outputCallback = callbacks.output;
    if (callbacks.status) statusCallback = callbacks.status;
    if (callbacks.preview) previewCallback = callbacks.preview;
  }

  function emitOutput(type, text) {
    if (outputCallback) outputCallback(type, text);
  }

  function emitStatus(msg) {
    if (statusCallback) statusCallback(msg);
  }

  /** 初始化 Pyodide */
  async function init() {
    if (ready) return true;
    emitStatus('正在加载 Pyodide 运行时…');
    try {
      if (typeof loadPyodide !== 'function') {
        throw new Error('Pyodide 脚本未加载');
      }
      pyodide = await loadPyodide({
        indexURL: 'vendor/pyodide/'
      });
      emitStatus('正在准备 Python 环境…');

      // 设置 stdout / stderr 重定向到 JS
      pyodide.setStdout({ batched: function (msg) { emitOutput('stdout', msg); } });
      pyodide.setStderr({ batched: function (msg) { emitOutput('stderr', msg); } });

      // 注入辅助函数：用于图形捕获和 REPL（不依赖第三方库）
      await pyodide.runPythonAsync(`
import sys, io, os, base64, json, traceback

# 图形捕获辅助函数
def _cf_capture_plot():
    """捕获 matplotlib 当前图形并返回 base64 PNG"""
    try:
        import matplotlib
        matplotlib.use('Agg')
        import matplotlib.pyplot as plt
        buf = io.BytesIO()
        plt.savefig(buf, format='png', dpi=100, bbox_inches='tight')
        buf.seek(0)
        data = base64.b64encode(buf.read()).decode('ascii')
        plt.close('all')
        return data
    except Exception:
        return None

_cf_ready = True
`);

      // 尝试预加载 numpy（失败不影响 IDE 启动）
      try {
        await pyodide.loadPackage('numpy');
        loadedPackages['numpy'] = true;
      } catch (e) {
        console.warn('numpy 预加载跳过:', e.message);
      }

      ready = true;
      emitStatus('Python ' + pyodide.version + ' 就绪');
      return true;
    } catch (e) {
      emitStatus('初始化失败: ' + e.message);
      emitOutput('stderr', '[初始化错误] ' + e.message + '\n');
      throw e;
    }
  }

  /** 执行 Python 代码 */
  async function run(code, options) {
    options = options || {};
    if (!ready) {
      await init();
    }
    if (running) {
      emitOutput('stderr', '[错误] 上一段代码仍在运行中\n');
      return { success: false, error: '代码正在运行中' };
    }

    running = true;
    var startTime = Date.now();
    emitOutput('info', '>>> 开始执行 ' + (options.filename || '代码') + ' …\n');

    try {
      // 清空之前的图形
      if (previewCallback) previewCallback('clear');

      // 包装代码：捕获异常、自动捕获图形
      var wrappedCode = `
import sys, io, traceback
_cf_capture = True
try:
    _cf_result = None
    exec(compile(${JSON.stringify(code)}, ${JSON.stringify(options.filename || '<string>')}, 'exec'), globals())
except BaseException as _cf_e:
    _cf_tb = traceback.format_exc()
    print(_cf_tb, file=sys.stderr)
    _cf_capture = False
`;

      await pyodide.runPythonAsync(wrappedCode);

      var elapsed = Date.now() - startTime;

      // 检查是否有 matplotlib 图形输出
      try {
        var plotData = pyodide.globals.get('_cf_capture_plot');
        if (plotData) {
          var b64 = plotData();
          if (b64 && previewCallback) {
            previewCallback('image', b64);
          }
        }
      } catch (e) { /* 无 matplotlib 或未生成图形 */ }

      // 检查执行是否出错
      var capture = pyodide.globals.get('_cf_capture');
      var success = capture !== false;
      if (success) {
        emitOutput('time', '--- 执行完成，耗时 ' + elapsed + ' ms ---\n');
      } else {
        emitOutput('stderr', '--- 执行失败，耗时 ' + elapsed + ' ms ---\n');
      }
      running = false;
      return { success: success, elapsed: elapsed };

    } catch (e) {
      running = false;
      emitOutput('stderr', '[运行时错误] ' + e.message + '\n');
      return { success: false, error: e.message };
    }
  }

  /** REPL 执行单行表达式 */
  async function repl(line) {
    if (!ready) await init();
    try {
      var wrapped = `
try:
    _cf_repl_result = eval(compile(${JSON.stringify(line)}, '<repl>', 'eval'))
    if _cf_repl_result is not None:
        print(repr(_cf_repl_result))
except SyntaxError:
    try:
        exec(compile(${JSON.stringify(line)}, '<repl>', 'exec'))
    except Exception as _e:
        print(traceback.format_exc(), file=sys.stderr)
except Exception:
    print(traceback.format_exc(), file=sys.stderr)
`;
      await pyodide.runPythonAsync(wrapped);
    } catch (e) {
      emitOutput('stderr', '[错误] ' + e.message + '\n');
    }
  }

  /** 加载 Python 库 */
  async function loadPackage(name) {
    if (!ready) await init();
    name = name.trim();
    if (!name) return false;
    emitOutput('info', '正在加载库: ' + name + ' …\n');
    try {
      await pyodide.loadPackage(name);
      loadedPackages[name] = true;
      emitOutput('result', '✓ 库 ' + name + ' 加载成功\n');
      return true;
    } catch (e) {
      emitOutput('stderr', '✗ 加载失败: ' + e.message + '\n');
      return false;
    }
  }

  /** 检查库是否已加载 */
  function isPackageLoaded(name) {
    return !!loadedPackages[name];
  }

  /** 获取库列表 */
  function getPackages() {
    return PACKAGES.map(function (p) {
      return Object.assign({}, p, { loaded: !!loadedPackages[p.name] });
    });
  }

  /** 检查语法（不执行） */
  async function checkSyntax(code) {
    if (!ready) await init();
    try {
      var escaped = JSON.stringify(code);
      var result = await pyodide.runPythonAsync(`
try:
    compile(${escaped}, '<syntax>', 'exec')
    "OK"
except SyntaxError as _e:
    f"{_e.lineno}:{_e.offset}:{_e.msg}"
`);
      return result === 'OK' ? null : result;
    } catch (e) {
      return e.message;
    }
  }

  /** 停止执行（通过中断信号） */
  function stop() {
    if (interruptBuffer && running) {
      interruptBuffer[0] = 2; // SIGINT
    }
    running = false;
  }

  /** 获取 Python 版本 */
  function getVersion() {
    return ready && pyodide ? pyodide.version : null;
  }

  /** 运行内置示例代码 */
  async function runExample(name) {
    var examples = {
      'graphics': `# -*- coding: utf-8 -*-
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

x = np.linspace(0, 10, 200)
plt.figure(figsize=(9, 5))
plt.plot(x, np.sin(x), label="sin(x)")
plt.plot(x, np.cos(x), label="cos(x)")
plt.xlabel("x")
plt.ylabel("y")
plt.title("三角函数")
plt.legend()
plt.grid(True, alpha=0.3)
plt.tight_layout()
print("图形已生成，请查看预览面板")
`,
      'datatype': `# Python 数据类型示例
name = "CodeForge"
age = 1
scores = [95, 88, 92]
info = {"name": name, "age": age, "scores": scores}

print("姓名:", info["name"])
print("平均分:", sum(scores) / len(scores))
print("类型:", type(info).__name__)
`
    };
    if (examples[name]) {
      return await run(examples[name], { filename: name + '.py' });
    }
  }

  global.PyRuntime = {
    init: init,
    run: run,
    repl: repl,
    loadPackage: loadPackage,
    isPackageLoaded: isPackageLoaded,
    getPackages: getPackages,
    checkSyntax: checkSyntax,
    stop: stop,
    getVersion: getVersion,
    runExample: runExample,
    isReady: function () { return ready; },
    isRunning: function () { return running; },
    setCallbacks: setCallbacks
  };
})(window);
