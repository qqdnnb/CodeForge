/* ============================================================
   filesystem.js - 虚拟文件系统（基于 localStorage）
   支持文件/文件夹的创建、删除、重命名、读写、导入导出
   ============================================================ */
(function (global) {
  'use strict';

  var STORAGE_KEY = 'codeforge_fs_v1';
  var ACTIVE_KEY = 'codeforge_active_v1';

  // 默认项目文件
  var DEFAULT_FILES = {
    'main.py': {
      type: 'file',
      content: '# -*- coding: utf-8 -*-\n"""\nCodeForge Python IDE\n欢迎使用专业移动端 Python 编程工具\n"""\n\nimport math\n\n\ndef greet(name):\n    """问候函数"""\n    return f"你好, {name}! 欢迎使用 CodeForge。"\n\n\ndef circle_area(radius):\n    """计算圆的面积"""\n    return math.pi * radius ** 2\n\n\nif __name__ == "__main__":\n    print(greet("开发者"))\n    print(f"半径为 5 的圆面积: {circle_area(5):.2f}")\n\n    # 试试列表推导式\n    squares = [x ** 2 for x in range(1, 6)]\n    print(f"平方数: {squares}")\n'
    },
    'utils': { type: 'folder' },
    'utils/helpers.py': {
      type: 'file',
      content: '# -*- coding: utf-8 -*-\n"""常用工具函数"""\n\n\ndef is_prime(n):\n    """判断是否为质数"""\n    if n < 2:\n        return False\n    for i in range(2, int(n ** 0.5) + 1):\n        if n % i == 0:\n            return False\n    return True\n\n\ndef reverse_string(s):\n    """反转字符串"""\n    return s[::-1]\n\n\ndef flatten(nested):\n    """展平嵌套列表"""\n    result = []\n    for item in nested:\n        if isinstance(item, list):\n            result.extend(flatten(item))\n        else:\n            result.append(item)\n    return result\n'
    },
    'examples': { type: 'folder' },
    'examples/hello.py': {
      type: 'file',
      content: '# 第一个 Python 程序\nprint("Hello, World!")\nprint("这是一个示例程序")\n'
    },
    'examples/graphics.py': {
      type: 'file',
      content: '# -*- coding: utf-8 -*-\n"""图形绘制示例 - 需要 matplotlib"""\nimport matplotlib\nmatplotlib.use("Agg")\nimport matplotlib.pyplot as plt\nimport numpy as np\n\nx = np.linspace(0, 10, 100)\ny = np.sin(x)\n\nplt.figure(figsize=(8, 5))\nplt.plot(x, y, label="sin(x)", color="#0e639c", linewidth=2)\nplt.xlabel("x")\nplt.ylabel("y")\nplt.title("正弦函数曲线")\nplt.legend()\nplt.grid(True, alpha=0.3)\nplt.tight_layout()\nplt.savefig("/tmp/plot.png")\nprint("图形已生成")\n'
    }
  };

  var fs = {};

  function load() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        fs = JSON.parse(raw);
      } else {
        fs = JSON.parse(JSON.stringify(DEFAULT_FILES));
        save();
      }
    } catch (e) {
      fs = JSON.parse(JSON.stringify(DEFAULT_FILES));
    }
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(fs));
      return true;
    } catch (e) {
      console.error('保存文件系统失败:', e);
      return false;
    }
  }

  function normalize(path) {
    if (!path) return '';
    path = path.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
    var parts = path.split('/').filter(Boolean);
    var result = [];
    parts.forEach(function (p) {
      if (p === '..') result.pop();
      else if (p !== '.') result.push(p);
    });
    return result.join('/');
  }

  function get(path) {
    path = normalize(path);
    return fs[path] || null;
  }

  function exists(path) {
    return !!get(path);
  }

  function isFile(path) {
    var item = get(path);
    return item && item.type === 'file';
  }

  function isFolder(path) {
    var item = get(path);
    return item && item.type === 'folder';
  }

  function readFile(path) {
    var item = get(path);
    return item && item.type === 'file' ? item.content : null;
  }

  function writeFile(path, content) {
    path = normalize(path);
    if (!path) return false;
    fs[path] = { type: 'file', content: content };
    return save();
  }

  function createFile(path, content) {
    path = normalize(path);
    if (!path || exists(path)) return false;
    fs[path] = { type: 'file', content: content || '' };
    // 确保父文件夹存在
    var parts = path.split('/');
    parts.pop();
    var parent = '';
    parts.forEach(function (p) {
      parent = parent ? parent + '/' + p : p;
      if (!fs[parent]) fs[parent] = { type: 'folder' };
    });
    return save();
  }

  function createFolder(path) {
    path = normalize(path);
    if (!path || exists(path)) return false;
    fs[path] = { type: 'folder' };
    var parts = path.split('/');
    parts.pop();
    var parent = '';
    parts.forEach(function (p) {
      parent = parent ? parent + '/' + p : p;
      if (!fs[parent]) fs[parent] = { type: 'folder' };
    });
    return save();
  }

  function deleteItem(path) {
    path = normalize(path);
    if (!path) return false;
    // 删除文件夹时递归删除子项
    Object.keys(fs).forEach(function (key) {
      if (key === path || key.indexOf(path + '/') === 0) {
        delete fs[key];
      }
    });
    return save();
  }

  function renameItem(oldPath, newPath) {
    oldPath = normalize(oldPath);
    newPath = normalize(newPath);
    if (!oldPath || !newPath || exists(newPath)) return false;
    var affected = Object.keys(fs).filter(function (key) {
      return key === oldPath || key.indexOf(oldPath + '/') === 0;
    });
    affected.forEach(function (key) {
      var newKey = newPath + key.slice(oldPath.length);
      fs[newKey] = fs[key];
      delete fs[key];
    });
    return save();
  }

  function listChildren(path) {
    path = normalize(path);
    var prefix = path ? path + '/' : '';
    var folders = [], files = [];
    Object.keys(fs).forEach(function (key) {
      if (!prefix) {
        if (key.indexOf('/') === -1) {
          (fs[key].type === 'folder' ? folders : files).push(key);
        }
      } else if (key.indexOf(prefix) === 0) {
        var rest = key.slice(prefix.length);
        if (rest && rest.indexOf('/') === -1) {
          (fs[key].type === 'folder' ? folders : files).push(key);
        }
      }
    });
    folders.sort();
    files.sort();
    return folders.concat(files);
  }

  function getFileExtension(path) {
    var name = path.split('/').pop();
    var idx = name.lastIndexOf('.');
    return idx > 0 ? name.slice(idx + 1).toLowerCase() : '';
  }

  function getFileName(path) {
    return path.split('/').pop();
  }

  function getActiveFile() {
    return localStorage.getItem(ACTIVE_KEY) || '';
  }

  function setActiveFile(path) {
    localStorage.setItem(ACTIVE_KEY, normalize(path));
  }

  function exportProject() {
    return JSON.stringify(fs, null, 2);
  }

  function importProject(json) {
    var data = JSON.parse(json);
    if (!data || typeof data !== 'object') throw new Error('无效的项目文件');
    fs = data;
    return save();
  }

  function getRecentFiles() {
    var raw = localStorage.getItem('codeforge_recent');
    return raw ? JSON.parse(raw) : [];
  }

  function addRecentFile(path) {
    var recent = getRecentFiles().filter(function (p) { return p !== path; });
    recent.unshift(path);
    recent = recent.slice(0, 20);
    localStorage.setItem('codeforge_recent', JSON.stringify(recent));
  }

  load();

  global.FS = {
    load: load,
    save: save,
    get: get,
    exists: exists,
    isFile: isFile,
    isFolder: isFolder,
    readFile: readFile,
    writeFile: writeFile,
    createFile: createFile,
    createFolder: createFolder,
    deleteItem: deleteItem,
    renameItem: renameItem,
    listChildren: listChildren,
    getFileExtension: getFileExtension,
    getFileName: getFileName,
    getActiveFile: getActiveFile,
    setActiveFile: setActiveFile,
    exportProject: exportProject,
    importProject: importProject,
    getRecentFiles: getRecentFiles,
    addRecentFile: addRecentFile,
    normalize: normalize
  };
})(window);
