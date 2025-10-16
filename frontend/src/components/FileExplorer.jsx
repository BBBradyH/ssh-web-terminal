import React, { useState, useEffect, useRef } from 'react';
import { Folder, File, FolderOpen, Home, ChevronRight, Upload, Download, RefreshCw, ArrowLeft, Search, Trash2, Edit, Plus, FolderPlus } from 'lucide-react';

const FileExplorer = ({ server, websocketService }) => {
  const [currentPath, setCurrentPath] = useState('~');
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [uploadProgress, setUploadProgress] = useState(null);
  const fileInputRef = useRef(null);

  // Load directory contents
  useEffect(() => {
    if (server && websocketService.authenticated) {
      loadDirectory(currentPath);
    }
  }, [server, currentPath]);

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
        // Create blob and download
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
        setUploadProgress(null);
        if (success) {
          loadDirectory(currentPath);
          alert('File uploaded successfully!');
        } else {
          alert('Upload failed: ' + message);
        }
      }
    };

    const handleFileError = ({ serverId, message }) => {
      if (serverId === server?.id) {
        setLoading(false);
        setUploadProgress(null);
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
    setSelectedFile(null);
  };

  const goBack = () => {
    const parts = currentPath.split('/').filter(p => p);
    parts.pop();
    const newPath = '/' + parts.join('/');
    navigateToPath(newPath || '/');
  };

  const goHome = () => {
    navigateToPath('~');
  };

  const handleFileClick = (file) => {
    if (file.type === 'directory') {
      const newPath = currentPath === '/' ? `/${file.name}` : `${currentPath}/${file.name}`;
      navigateToPath(newPath);
    } else {
      setSelectedFile(file);
    }
  };

  const downloadFile = (file) => {
    const filePath = currentPath === '/' ? `/${file.name}` : `${currentPath}/${file.name}`;
    websocketService.globalSocket.emit('files:download', {
      serverId: server.id,
      path: filePath
    });
  };

  const handleUpload = (event) => {
    const file = event.target.files[0];
    if (!file) return;

    setUploadProgress({ filename: file.name, progress: 0 });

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

      setUploadProgress({ filename: file.name, progress: 100 });
    };

    reader.readAsArrayBuffer(file);
  };

  const deleteFile = (file) => {
    if (!window.confirm(`Are you sure you want to delete "${file.name}"?`)) {
      return;
    }

    const filePath = currentPath === '/' ? `/${file.name}` : `${currentPath}/${file.name}`;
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

  const formatDate = (dateString) => {
    return new Date(dateString).toLocaleString();
  };

  if (!server) {
    return (
      <div className="flex items-center justify-center h-full text-gray-500">
        <div className="text-center">
          <Folder className="w-16 h-16 mx-auto mb-4 opacity-50" />
          <p className="text-lg mb-2">No Server Selected</p>
          <p className="text-sm">Click on a server to browse its files</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-gray-900">
      {/* Toolbar */}
      <div className="bg-gray-800 border-b border-gray-700 p-4">
        <div className="flex items-center gap-2 mb-3">
          <button
            onClick={goBack}
            className="p-2 bg-gray-700 hover:bg-gray-600 rounded"
            title="Go Back"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <button
            onClick={goHome}
            className="p-2 bg-gray-700 hover:bg-gray-600 rounded"
            title="Go Home"
          >
            <Home className="w-4 h-4" />
          </button>
          <button
            onClick={() => loadDirectory(currentPath)}
            className="p-2 bg-gray-700 hover:bg-gray-600 rounded"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={() => fileInputRef.current?.click()}
            className="p-2 bg-blue-600 hover:bg-blue-700 rounded"
            title="Upload File"
          >
            <Upload className="w-4 h-4" />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            onChange={handleUpload}
            className="hidden"
          />
        </div>

        {/* Breadcrumb */}
        <div className="flex items-center gap-1 text-sm mb-3 overflow-x-auto">
          <span className="text-gray-400">Path:</span>
          {currentPath.split('/').filter(p => p).map((part, idx, arr) => {
            const pathToHere = '/' + arr.slice(0, idx + 1).join('/');
            return (
              <React.Fragment key={idx}>
                <ChevronRight className="w-3 h-3 text-gray-500" />
                <button
                  onClick={() => navigateToPath(pathToHere)}
                  className="text-blue-400 hover:underline"
                >
                  {part}
                </button>
              </React.Fragment>
            );
          })}
          {currentPath === '/' && <span className="text-gray-400 ml-2">root</span>}
        </div>

        {/* Search */}
        <div className="relative">
          <Search className="w-4 h-4 absolute left-2 top-2 text-gray-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search files..."
            className="w-full pl-8 pr-3 py-1 bg-gray-700 border border-gray-600 rounded text-sm focus:outline-none focus:border-blue-500"
          />
        </div>

        {/* Upload Progress */}
        {uploadProgress && (
          <div className="mt-3 p-2 bg-blue-900 bg-opacity-30 rounded text-sm">
            Uploading: {uploadProgress.filename}
          </div>
        )}
      </div>

      {/* File List */}
      <div className="flex-1 overflow-y-auto p-4">
        {loading ? (
          <div className="flex items-center justify-center h-full text-gray-500">
            <RefreshCw className="w-8 h-8 animate-spin" />
          </div>
        ) : (
          <div className="space-y-1">
            {filteredFiles.length === 0 ? (
              <div className="text-center text-gray-500 py-8">
                <p>No files found</p>
              </div>
            ) : (
              filteredFiles.map((file, idx) => (
                <div
                  key={idx}
                  className={`flex items-center justify-between p-3 rounded-lg cursor-pointer transition-colors ${
                    selectedFile?.name === file.name
                      ? 'bg-blue-900 bg-opacity-30'
                      : 'bg-gray-800 hover:bg-gray-700'
                  }`}
                  onClick={() => handleFileClick(file)}
                >
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    {file.type === 'directory' ? (
                      <FolderOpen className="w-5 h-5 text-blue-400 flex-shrink-0" />
                    ) : (
                      <File className="w-5 h-5 text-gray-400 flex-shrink-0" />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-sm truncate">{file.name}</div>
                      <div className="text-xs text-gray-400">
                        {file.type === 'file' && formatSize(file.size)} • {file.permissions}
                      </div>
                    </div>
                  </div>

                  {file.type === 'file' && (
                    <div className="flex gap-1 ml-2">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          downloadFile(file);
                        }}
                        className="p-1.5 bg-green-600 hover:bg-green-700 rounded"
                        title="Download"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteFile(file);
                        }}
                        className="p-1.5 bg-red-600 hover:bg-red-700 rounded"
                        title="Delete"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default FileExplorer;
