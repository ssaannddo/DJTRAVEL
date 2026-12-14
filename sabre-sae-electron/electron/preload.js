'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('sabre',Object.freeze({selectFiles:()=>ipcRenderer.invoke('select-files'),selectFolder:()=>ipcRenderer.invoke('select-folder'),selectOutput:()=>ipcRenderer.invoke('select-output'),defaults:()=>ipcRenderer.invoke('get-defaults'),process:args=>ipcRenderer.invoke('process',args),openOutput:p=>ipcRenderer.invoke('open-output',p)}));
