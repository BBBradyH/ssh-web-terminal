import React, { useState, useEffect, useRef } from 'react';
import { Folder, File, FolderOpen, Home, ChevronRight, Upload, Download, RefreshCw, ArrowLeft, Search, Trash2 } from 'lucide-react';

const FileExplorerSidebar = ({ server, websocketService, onOpenFile }) => {
  const [currentPath, setCurrentPath] = useState('~');
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [editingPath, setEditingPath] = useState(false);
  const [pathInput, setPathInput] = useState('~');
  const fileInputRef = useRef(null);
  const clickTimerRef = useRef(null);

  // Load directory contents - only when path or server ID changes
  useEffect(() => {
    if (server && websocketService.authenticated) {
      loadDirectory(currentPath);
    }
  }, [server?.id, currentPath, websocketService.authenticated]);

  // Listen for file explorer events
  useEffect(() => {
    if (!websocketService.globalSocket) return;

    const handleFileList = ({ serverId, path, files: fileList }) => {
      if (serverId === server?.id && path === currentPath) {
        setFiles(fileList || []);
        setLoading(false);
      }
    };

    const handleFileDownload = ({ serverId, filename, content, mimeType }) => {
      if (serverId === server?.id) {
        const blob = new Blob([Buffer.from(content, 'base64')], { type: mimeType });
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        window.URL.revokeObjectURL(url);
        document.body.removeChild(a);
      }
    };

    const handleFileUploaded = ({ serverId, success, message }) => {
      if (serverId === server?.id) {
        if (success) {
          loadDirectory(currentPath);
        } else {
          alert('Upload failed: ' + message);
        }
      }
    };

    const handleFileError = ({ serverId, message }) => {
      if (serverId === server?.id) {
        setLoading(false);
        alert('Error: ' + message);
      }
    };

    websocketService.globalSocket.on('files:list', handleFileList);
    websocketService.globalSocket.on('files:download', handleFileDownload);
    websocketService.globalSocket.on('files:uploaded', handleFileUploaded);
    websocketService.globalSocket.on('files:error', handleFileError);

    return () => {
      websocketService.globalSocket.off('files:list', handleFileList);
      websocketService.globalSocket.off('files:download', handleFileDownload);
      websocketService.globalSocket.off('files:uploaded', handleFileUploaded);
      websocketService.globalSocket.off('files:error', handleFileError);
    };
  }, [websocketService.globalSocket, server, currentPath]);

  const loadDirectory = (path) => {
    if (!server) return;
    setLoading(true);
    websocketService.globalSocket.emit('files:list', {
      serverId: server.id,
      path: path
    });
  };

  const navigateToPath = (path) => {
    setCurrentPath(path);
    setPathInput(path);
    setSelectedFile(null);
    setEditingPath(false);
  };

  const goBack = () => {
    if (currentPath === '~') {
      return;
    }

    // Handle paths starting with ~/
    if (currentPath.startsWith('~/')) {
      const parts = currentPath.substring(2).split('/').filter(p => p);
      parts.pop();
      const newPath = parts.length > 0 ? `~/${parts.join('/')}` : '~';
      navigateToPath(newPath);
    } else {
      // Handle absolute paths
      const parts = currentPath.split('/').filter(p => p);
      parts.pop();
      const newPath = parts.length > 0 ? '/' + parts.join('/') : '/';
      navigateToPath(newPath);
    }
  };

  const goHome = () => {
    navigateToPath('~');
  };

  const isTextFile = (filename) => {
    const textExtensions = [
      'txt', 'js', 'jsx', 'ts', 'tsx', 'py', 'json', 'html', 'css', 'scss',
      'md', 'yaml', 'yml', 'xml', 'sh', 'bash', 'conf', 'config', 'env',
      'sql', 'php', 'java', 'c', 'cpp', 'h', 'go', 'rs', 'rb', 'log',
      'ini', 'cfg', 'properties', 'toml', 'gitignore', 'dockerignore',
      'service', 'timer', 'socket', 'mount', 'target', 'path'
    ];
    const ext = filename.split('.').pop().toLowerCase();
    return textExtensions.includes(ext) || !filename.includes('.');
  };

  const handleFileClick = (file) => {
    if (file.type === 'directory') {
      const newPath = currentPath === '~' ? `~/${file.name}` :
                      currentPath === '/' ? `/${file.name}` :
                      `${currentPath}/${file.name}`;
      navigateToPath(newPath);
    } else {
      // Handle double-click for text files
      if (clickTimerRef.current === null) {
        // First click
        setSelectedFile(file);
        clickTimerRef.current = setTimeout(() => {
          clickTimerRef.current = null;
        }, 300);
      } else {
        // Second click (double-click)
        clearTimeout(clickTimerRef.current);
        clickTimerRef.current = null;

        const isText = isTextFile(file.name);

        // Open text files in editor, ignore others
        if (isText && onOpenFile) {
          const filePath = currentPath === '~' ? `~/${file.name}` :
                           currentPath === '/' ? `/${file.name}` :
                           `${currentPath}/${file.name}`;
          onOpenFile(filePath, file.name);
        } else if (!isText) {
        } else if (!onOpenFile) {
          console.error('onOpenFile is not defined!');
        }
      }
    }
  };

  const downloadFile = (file) => {
    const filePath = currentPath === '~' ? `~/${file.name}` :
                     currentPath === '/' ? `/${file.name}` :
                     `${currentPath}/${file.name}`;
    websocketService.globalSocket.emit('files:download', {
      serverId: server.id,
      path: filePath
    });
  };

  const handleUpload = (event) => {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      const base64Content = btoa(
        new Uint8Array(e.target.result).reduce(
          (data, byte) => data + String.fromCharCode(byte),
          ''
        )
      );

      websocketService.globalSocket.emit('files:upload', {
        serverId: server.id,
        path: currentPath,
        filename: file.name,
        content: base64Content
      });
    };

    reader.readAsArrayBuffer(file);
  };

  const deleteFile = (file) => {
    if (!window.confirm(`Delete "${file.name}"?`)) return;

    const filePath = currentPath === '~' ? `~/${file.name}` :
                     currentPath === '/' ? `/${file.name}` :
                     `${currentPath}/${file.name}`;
    websocketService.globalSocket.emit('files:delete', {
      serverId: server.id,
      path: filePath
    });

    setTimeout(() => loadDirectory(currentPath), 500);
  };

  const filteredFiles = files.filter(file =>
    file.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const formatSize = (size) => {
    // Size is already formatted by backend (e.g., "4.0K", "1.5M")
    return size;
  };

  if (!server) {
    return (
      <div className="flex items-center justify-center h-full text-gray-500">
        <div className="text-center p-4">
          <Folder className="w-12 h-12 mx-auto mb-2 opacity-50" />
          <p className="text-xs">No Server</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-gray-800 overflow-hidden">
      {/* Header */}
      <div className="p-3 border-b border-gray-700 flex-shrink-0">
        <div className="flex items-center justify-between mb-2">
          <h2 className="font-semibold text-sm flex items-center gap-2">
            <Folder className="w-4 h-4" />
            Files
          </h2>
          <div className="flex gap-1">
            <button
              onClick={goBack}
              className="p-1 bg-gray-700 hover:bg-gray-600 rounded"
              title="Back"
            >
              <ArrowLeft className="w-3 h-3" />
            </button>
            <button
              onClick={goHome}
              className="p-1 bg-gray-700 hover:bg-gray-600 rounded"
              title="Home"
            >
              <Home className="w-3 h-3" />
            </button>
            <button
              onClick={() => loadDirectory(currentPath)}
              className="p-1 bg-gray-700 hover:bg-gray-600 rounded"
              title="Refresh"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={() => fileInputRef.current?.click()}
              className="p-1 bg-blue-600 hover:bg-blue-700 rounded"
              title="Upload"
            >
              <Upload className="w-3 h-3" />
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            onChange={handleUpload}
            className="hidden"
          />
        </div>

        {/* Path display - editable */}
        <div className="mb-2">
          {editingPath ? (
            <input
              type="text"
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  navigateToPath(pathInput);
                } else if (e.key === 'Escape') {
                  setPathInput(currentPath);
                  setEditingPath(false);
                }
              }}
              onBlur={() => {
                setPathInput(currentPath);
                setEditingPath(false);
              }}
              autoFocus
              className="w-full text-xs text-white bg-gray-700 border border-blue-500 rounded px-2 py-1 focus:outline-none"
            />
          ) : (
            <div
              className="w-full text-xs text-white bg-gray-700 border border-gray-600 rounded px-2 py-1 cursor-text hover:border-gray-500 transition-colors"
              title="Click to edit path"
              onClick={() => {
                setEditingPath(true);
              }}
            >
              {currentPath}
            </div>
          )}
        </div>

        {/* Search */}
        <div className="relative">
          <Search className="w-3 h-3 absolute left-2 top-1.5 text-gray-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search..."
            className="w-full pl-7 pr-2 py-1 bg-gray-700 border border-gray-600 rounded text-xs focus:outline-none focus:border-blue-500"
          />
        </div>
      </div>

      {/* File List */}
      <div className="flex-1 overflow-y-auto p-2" style={{maxHeight: '100%'}}>
        {loading ? (
          <div className="flex items-center justify-center h-full text-gray-500">
            <RefreshCw className="w-6 h-6 animate-spin" />
          </div>
        ) : filteredFiles.length === 0 ? (
          <div className="text-center text-gray-500 py-4 text-xs">
            <p>No files</p>
          </div>
        ) : (
          <div className="space-y-1">
            {filteredFiles.map((file, idx) => (
              <div
                key={idx}
                className={`p-2 rounded cursor-pointer transition-colors ${
                  selectedFile?.name === file.name
                    ? 'bg-blue-900 bg-opacity-30'
                    : 'bg-gray-700 hover:bg-gray-600'
                }`}
                onClick={() => handleFileClick(file)}
              >
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    {file.type === 'directory' ? (
                      <FolderOpen className="w-3 h-3 text-blue-400 flex-shrink-0" />
                    ) : (
                      <File className="w-3 h-3 text-gray-400 flex-shrink-0" />
                    )}
                    <span className="text-xs truncate">{file.name}</span>
                  </div>
                </div>

                {file.type === 'file' && (
                  <div className="flex items-center justify-between mt-1">
                    <span className="text-xs text-gray-400">
                      {formatSize(file.size)}
                    </span>
                    <div className="flex gap-1">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          downloadFile(file);
                        }}
                        className="p-0.5 bg-green-600 hover:bg-green-700 rounded"
                        title="Download"
                      >
                        <Download className="w-2.5 h-2.5" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteFile(file);
                        }}
                        className="p-0.5 bg-red-600 hover:bg-red-700 rounded"
                        title="Delete"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default FileExplorerSidebar;
