import React, { useRef, useEffect } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import '@xterm/xterm/css/xterm.css';

const TerminalView = React.memo(({ terminalId, isActive, websocketService, terminalInstancesRef, terminalBuffersRef }) => {
  const terminalContainerRef = useRef(null);

  useEffect(() => {
    if (isActive) {
      const { fitAddon } = terminalInstancesRef.current.get(terminalId) || {};
      if (fitAddon) {
        setTimeout(() => fitAddon.fit(), 10);
      }
    }
  }, [isActive]);

  useEffect(() => {
    if (!terminalContainerRef.current) return;

    let { xterm, fitAddon } = terminalInstancesRef.current.get(terminalId) || {};
    let isInitializing = false;

    if (!xterm) {
      isInitializing = true;
      xterm = new XTerm({
        cursorBlink: true,
        fontSize: 14,
        fontFamily: '"Courier New", Courier, monospace',
        theme: {
          background: '#000000',
          foreground: '#00ff00',
          cursor: '#00ff00',
          cursorAccent: '#000000',
          selection: 'rgba(255, 255, 255, 0.3)',
          black: '#000000',
          red: '#ff0000',
          green: '#00ff00',
          yellow: '#ffff00',
          blue: '#0000ff',
          magenta: '#ff00ff',
          cyan: '#00ffff',
          white: '#ffffff',
          brightBlack: '#808080',
          brightRed: '#ff8080',
          brightGreen: '#80ff80',
          brightYellow: '#ffff80',
          brightBlue: '#8080ff',
          brightMagenta: '#ff80ff',
          brightCyan: '#80ffff',
          brightWhite: '#ffffff'
        },
        scrollback: 10000,
        allowTransparency: false
      });

      fitAddon = new FitAddon();
      xterm.loadAddon(fitAddon);
      xterm.loadAddon(new WebLinksAddon());

      terminalInstancesRef.current.set(terminalId, { xterm, fitAddon });

      xterm.onData((data) => {
        websocketService.sendInput(terminalId, data);
      });

      xterm.onResize(({ cols, rows }) => {
        if (websocketService.globalSocket && websocketService.globalSocket.connected) {
          websocketService.globalSocket.emit('terminal:resize', { terminalId, cols, rows });
        }
      });

      xterm.open(terminalContainerRef.current);
      fitAddon.fit();

      const buffer = terminalBuffersRef.current.get(terminalId);
      if (buffer) {
        xterm.write(buffer);
        terminalBuffersRef.current.delete(terminalId);
      }
    }

    // Focus when becoming active
    if (isActive && xterm) {
      xterm.focus();
      if (!isInitializing) {
        fitAddon.fit();
      }
    }

    const handleResize = () => {
      if (isActive && fitAddon) {
        fitAddon.fit();
      }
    };

    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
    };
  }, [isActive, terminalId]);

  return (
    <div
      ref={terminalContainerRef}
      className={`flex-1 min-h-0 ${isActive ? '' : 'hidden'}`}
      style={{
        width: '100%',
        height: '100%',
        outline: 'none',
      }}
    ></div>
  );
});

export default TerminalView;
