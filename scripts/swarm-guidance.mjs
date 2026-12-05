import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function swarmGuidance(registry) {
  const cli=fileURLToPath(new URL('./swarm.mjs',import.meta.url));
  return `### Swarm 协作模式\n\n用户请求 Swarm、蜂群，或团队任务有依赖与独立验收时，先读 [Swarm 模式](references/teammode-swarm.md) 和 [CLI 契约](references/swarm-protocol.md)。这是现有 Teammode 的模式，不另建第二名册或第二技能入口。当前会话隔离、中文通信与换代规则继续适用。\nSwarm CLI: ${cli}\nRegistry: ${registry}\n共同输入 workspace、teamId、conversationId、actorId 来自当前主聊天和真实名册，写 UTF-8 JSON 并使用 --input ABS_JSON。状态脚本不投递 native 消息、不唤醒空闲成员；协调者负责先检查再派工。\n`;
}

export function memberSwarmGuidance(root) {
  return `若本轮已启用 Swarm 模式，先读 ${path.join(root,'references/teammode-swarm.md')} 及 ${path.join(root,'references/swarm-protocol.md')}。使用分配的 taskId 和公共中文 brief，直接向相关同伴报告接口与证据。post 只是公共记录，native 成功后才 post-result delivered，由快照派生一次消息，同文不再 event.mjs record；send_message 不唤醒空闲成员，需要续做由协调者检查后 followup_task。实施者 submit 后交接并返回真实 final，独立 verifier 才能 accept/reject；不要自行 complete、自验收、换代或派工。`;
}

export async function swarmResources() {
  const bundled=new URL('../resources/teammode-swarm/SKILL.md',import.meta.url);
  let source;
  try {source=await fs.readFile(bundled,'utf8');}
  catch(error) {if(error.code!=='ENOENT')throw error;source=await fs.readFile(new URL('../skills/teammode-swarm/SKILL.md',import.meta.url),'utf8');}
  const protocol=await fs.readFile(new URL('../docs/swarm-protocol.md',import.meta.url),'utf8');
  return {
    'references/teammode-swarm.md':source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/,'').replace('../../docs/swarm-protocol.md','swarm-protocol.md'),
    'references/swarm-protocol.md':protocol,
  };
}
