const defaults={name:'Teammode',toolPrefix:'teammode',version:'1.3.4'};
export const panelConfig=Object.freeze({...defaults,...globalThis.__PANEL_CONFIG__});
export const panelToolName=suffix=>`${panelConfig.toolPrefix}_${suffix}`;
