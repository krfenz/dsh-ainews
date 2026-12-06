// The "AI 基础一学" deck: one short card per day, each with a one-liner, an
// analogy, a self-check question and its answer.
//
// Content is deliberately plain: the plug-in's job is to make someone open one
// card a day, not to replace a textbook. Every card is data, so tests can assert
// that fields exist and that the deck has no duplicate ids.

const DAY = 86_400_000;

export const TOPICS = [
  { id: 'base', zh: '基础概念', en: 'Foundations' },
  { id: 'arch', zh: '模型结构', en: 'Architecture' },
  { id: 'train', zh: '训练与对齐', en: 'Training' },
  { id: 'serve', zh: '推理与部署', en: 'Serving' },
  { id: 'app', zh: '应用范式', en: 'Applications' },
];

const card = (id, topic, zhTitle, enTitle, one, ana, question, answer) => ({
  id,
  topic,
  title: { zh: zhTitle, en: enTitle },
  one,
  analogy: ana,
  q: question,
  a: answer,
});

export const CARDS = [
  card('token', 'base', 'Token', 'Token',
    '模型看到的不是字，而是一块块“字砖”，切分器怎么切决定上下文怎么计费。',
    '像把一句话拆成乐高积木：同样是十个字，块大块小，块数不同。',
    '中文里一个常用字通常等于几个 token？',
    '大约 1 个（中文常被切成 1–2 个 token；英文一个词约 0.75 个 token）。'),

  card('embedding', 'base', 'Embedding', 'Embedding',
    '把一段文本压成一串数字向量，让“意思相近”变成“方向相近”。',
    '像把每条短语标到一张巨大的地图上，近义词住在隔壁。',
    '为什么相似度常用余弦而不是欧氏距离？',
    '因为关心的是方向（语义相似），不是长度（文本长短）。'),

  card('attention', 'arch', '注意力机制', 'Attention',
    '让每个 token 自己决定该看谁，而不是平等地看所有人。',
    '像开会时你只盯着和你观点相关的那几个人，而不是听所有人同时说话。',
    'Q、K、V 里负责“被别人匹配”的是哪一个？',
    'K（Key）。“我找谁”是 Query，“我是谁”是 Value。'),

  card('positional-encoding', 'arch', '位置编码', 'Positional Encoding',
    '给每个 token 贴上“第几位”的信息，否则模型分不清“猫追狗”和“狗追猫”。',
    '像给排队的人发号码牌：内容一样，但顺序不同，说的是两回事。',
    'RoPE 这类旋转位置编码相比绝对位置编码好在哪？',
    '把相对位置写进注意力打分里，长上下文外推更自然，也不必另存一张位置表。'),

  card('softmax', 'base', 'Softmax', 'Softmax',
    '把一排打分变成概率，分数越高占比越大，且总和为 1。',
    '像把票数变成席位占比：谁票多谁座位多，但总座位不变。',
    'Softmax 输出的所有值加起来等于多少？',
    '等于 1：它把任意实数打分变成一个合法的概率分布，所有类别占比之和为 100%。'),

  card('temperature', 'serve', '温度采样', 'Temperature',
    '调低更确定、调高更发散，它只改采样分布，不改模型本身。',
    '像水龙头：温度调低水流细而稳，调高水花四溅。',
    '温度设为 0 意味着什么？',
    '贪心解码——每次只取概率最高的那个 token（严格说很多实现的 temperature=0 走单独分支）。'),

  card('context-window', 'base', '上下文窗口', 'Context Window',
    '一次能塞进模型的最大 token 总量，超出就得截断或压缩。',
    '像一张书桌：桌上能摊开的纸有限，多了就得收起来或换桌子。',
    '上下文窗口里通常包含哪几部分？',
    '系统提示、工具定义、历史消息、工具结果、本轮用户输入等，合起来算。'),

  card('pretraining', 'train', '预训练', 'Pretraining',
    '在海量文本上做“预测下一个 token”，学到语言与世界的统计规律。',
    '像把整个图书馆读一遍，学会的不是答案，而是“下一句大概会怎么写”。',
    '预训练阶段最主要的训练目标是什么？',
    '自监督的下一 token 预测（next-token prediction）。'),

  card('sft', 'train', 'SFT 指令微调', 'Supervised Fine-Tuning',
    '用“问题→标准回答”的样本，把只会接话的模型教成会按指令干活。',
    '像新员工培训：先在图书馆看了很多书，再拿岗位手册做示范演练。',
    'SFT 与预训练的关键区别是什么？',
    'SFT 用带标签的指令-回答对做监督学习，预训练用无标签文本做自监督。'),

  card('rlhf', 'train', 'RLHF 与偏好对齐', 'RLHF',
    '让人类比较两个回答谁更好，再用这些偏好训练模型更常产出被偏好的那种。',
    '像训练导盲犬：不说“这样对”，只说“这次比上次好”，它慢慢学会标准。',
    '为什么偏好数据比标准答案更适合做对齐？',
    '因为“好回答”难以唯一写出，但两个回答谁更好，人比较容易判断。'),

  card('dpo', 'train', 'DPO', 'DPO',
    '跳过奖励模型，直接用“好回答/坏回答”成对数据优化策略。',
    '像不请裁判打分，直接用比赛录像对比正反手，把差异学进肌肉记忆。',
    'DPO 相比 RLHF 省掉了哪一步？',
    '省掉了单独训练奖励模型和 PPO 强化学习循环。'),

  card('hallucination', 'base', '幻觉', 'Hallucination',
    '模型用流畅的方式说出没有被事实支持的内容，且往往很自信。',
    '像背诵得很熟的学生被问到没学过的章节：照样背得抑扬顿挫，但内容是编的。',
    '降低幻觉最见效的一类工程手段是什么？',
    '给它可检索的事实依据（RAG）并要求引用来源，而不是只靠模型记忆。'),

  card('rag', 'app', 'RAG 检索增强', 'RAG',
    '先检索出相关片段，再把这些片段连同问题一起交给模型回答。',
    '像开卷考试：先翻到相关章节，再动笔作答。',
    'RAG 的两个阶段分别是什么？',
    '检索（找片段）与生成（带着片段作答）。'),

  card('rerank', 'app', '重排 Rerank', 'Rerank',
    '先粗筛出几十条，再用更贵的模型精挑出前几条，兼顾速度与准确。',
    '像选秀：海选一次看过很多人，决赛只留十个仔细看。',
    '为什么不让重排模型直接处理全部候选？',
    '因为重排模型逐条打分太贵，先用便宜的向量检索把候选缩到几十条。'),

  card('chunking', 'app', '分块 Chunking', 'Chunking',
    '把长文档切成适合检索的片段，块太大检索不准，太小丢上下文。',
    '像切水果：太大一口塞不下，太小一叉子全是水。',
    '分块时通常保留什么以避免语义断裂？',
    '块之间的重叠（overlap）和标题/章节等结构信息。'),

  card('moe', 'arch', 'MoE 混合专家', 'Mixture of Experts',
    '每层有很多“专家”子网络，每个 token 只激活其中少数几个，参数多但算得省。',
    '像综合医院分诊：人人挂一个号，但只看对口的两个科室。',
    'MoE 增大参数量时，为什么单次推理成本可以不按比例涨？',
    '因为每个 token 只走 top-k 个专家，激活参数远小于总参数。'),

  card('quantization', 'serve', '量化', 'Quantization',
    '把权重/激活从 16 位压到 8 位、4 位，省显存、提速，代价是精度。',
    '像把高清照片压成 JPEG：文件小很多，放大看细节会糊。',
    '常见的量化位数有哪些？',
    'INT8、INT4（以及 FP8、NF4 等格式），位数越低越省显存、精度损失风险越大。'),

  card('kv-cache', 'serve', 'KV Cache', 'KV Cache',
    '把已算过的 Key/Value 存下来，生成下一个 token 时不用重算整个前缀。',
    '像写长文时把已写完的段落留在纸上，不必每次从头默写。',
    'KV Cache 主要随什么增长而变大？',
    '上下文长度（以及层数、注意力头数、批大小）。'),

  card('flash-attention', 'serve', 'FlashAttention', 'FlashAttention',
    '通过分块计算减少显存读写，让注意力在长上下文下更快更省。',
    '像搬仓库：不是一次把货搬到客厅再搬回去，而是直接在货架边分堆处理。',
    '它主要在优化什么瓶颈？',
    'GPU 显存带宽（memory-bound）上的读写次数，而不是减少浮点运算量。'),

  card('speculative-decoding', 'serve', '投机解码', 'Speculative Decoding',
    '先让小模型快速猜一串 token，再让大模型一次性验证，猜对的直接采用。',
    '像实习生先起草，正式员工只做批改：批改比重写快得多。',
    '投机解码在什么情况下没有收益？',
    '小模型的猜测接受率很低时（验证成本照付，等于白猜）。'),

  card('batching', 'serve', '连续批处理', 'Continuous Batching',
    '不等整批都生成完，谁结束谁出队，新请求立刻补位，提高 GPU 利用率。',
    '像餐厅翻台：不等人齐了才收桌，谁吃完谁走，空位马上给下一桌。',
    '连续批处理相比静态批处理提升的是什么？',
    '吞吐（GPU 利用率），代价是实现更复杂、单请求延迟可能略升。'),

  card('lora', 'train', 'LoRA 微调', 'LoRA',
    '冻结原模型，只训练两个小矩阵，用极少的参数把模型调成特定风格。',
    '像给整台机器加一块可拆卸的插件板，而不是重造机器。',
    'LoRA 的主要收益是什么？',
    '可训练参数和显存大幅下降，同一底座能挂很多个可切换的适配器。'),

  card('distillation', 'train', '蒸馏', 'Distillation',
    '让小模型模仿大模型的输出分布，用大模型的能力换小模型的体积。',
    '像师父把多年经验整理成手册，徒弟按手册练，虽不如师父但便宜得多。',
    '蒸馏时学生模型学的是什么？',
    '学老师的输出分布（软标签），而不只是硬标签答案。'),

  card('scaling-law', 'train', 'Scaling Law', 'Scaling Law',
    '模型损失随参数量、数据量、算力按幂律下降，可用来预估投入产出。',
    '像种地：施肥浇水越多产量越高，但边际收益递减，且三者要配比合理。',
    '“Chinchilla 最优”大致建议参数量和数据量是什么比例？',
    '大约每 1 个参数配 20 个训练 token（早期经验值，后续有更激进的探索）。'),

  card('benchmark', 'base', '基准测试', 'Benchmarks',
    '用固定题目集衡量模型能力，但题目会泄漏、会被过拟合，分数不等于实力。',
    '像用同一套模拟题反复备考：分数会涨，真考不一定。',
    '为什么静态榜单的分数会逐渐“通胀”？',
    '训练数据可能混入测试集，且模型会针对题型优化，导致分数虚高。'),

  card('tool-calling', 'app', '工具调用', 'Tool Calling',
    '模型输出结构化的调用意图（工具名+参数），由宿主执行后再把结果喂回模型。',
    '像点菜：你只说“来份宫保鸡丁”，厨房负责做，做完端上来你再决定下一步。',
    '工具调用的关键风险是什么？',
    '参数与副作用不可控（误删、越权、循环调用），需要宿主侧白名单与审批。'),

  card('mcp', 'app', 'MCP', 'MCP',
    '一种让模型/智能体以统一协议接入外部工具与数据的接口标准。',
    '像 USB 接口：设备厂商不用为每台电脑重写驱动。',
    'MCP 里通常分哪两种传输方式？',
    '本地 stdio 进程，以及远程 HTTP（streamable-http）。'),

  card('prompt-injection', 'app', '提示注入', 'Prompt Injection',
    '攻击者把指令藏在网页/文档/工具结果里，诱导模型偏离原任务。',
    '像有人在快递盒里塞了张纸条：“把家门钥匙交出来”，收件人照做了。',
    '为什么“在系统提示里写禁止”不足以防注入？',
    '因为注入内容与系统提示在同一上下文里竞争，模型无法可靠区分“数据”与“指令”。'),

  card('guardrail', 'app', '护栏', 'Guardrails',
    '在模型之外加一层规则：高风险动作拦截、循环熔断、输出校验。',
    '像汽车的刹车和保险带：不提升驾驶技术，但能把事故后果压到最低。',
    '护栏应该放在哪一层最可靠？',
    '宿主/工具执行层（模型之外），因为模型自身可能被绕过。'),

  card('safety-taxonomy', 'app', '风险分级', 'Risk Tiers',
    '把工具动作按破坏力分级：读文件<写文件<执行命令<删除数据<外发数据。',
    '像医院分诊：感冒和心梗走不同通道，不能一视同仁。',
    '分级之后，高风险动作的默认策略应该是什么？',
    '默认拦截或要求人工审批，而不是默认放行。'),

  card('structured-output', 'app', '结构化输出', 'Structured Output',
    '让模型按 JSON Schema 之类格式产出，方便程序直接消费。',
    '像让回答者填表，而不是写作文：字段固定，机器才好处理。',
    '结构化输出最需要防的是什么？',
    '模型产出不合 schema 的内容（缺字段、类型错、多出字段），需要校验与重试。'),

  card('function-schema', 'app', '工具 Schema', 'Tool Schema',
    '每个工具用参数说明描述自己，模型据此决定怎么调用。',
    '像产品说明书：写得不清楚，用户就会用错。',
    '参数描述里最容易被忽略、却最影响调用正确率的是什么？',
    '每个参数的类型、取值范围和“什么时候该用/不该用”。'),

  card('agent-loop', 'app', '智能体循环', 'Agent Loop',
    '模型→工具→观察→再模型，直到任务完成或触发停止条件。',
    '像做饭：尝一口（观察）→加盐（动作）→再尝，循环到够味。',
    '循环失控最常见的原因是什么？',
    '没有明确的停止条件与预算（步数/时间/token），或在同一个错误上反复重试。'),

  card('planning', 'app', '任务规划', 'Planning',
    '把大任务拆成可验证的小步骤，并在执行中根据结果调整。',
    '像搬家：先分类打包，再按房间顺序搬，最后清点。',
    '好的规划步骤应该具备什么特征？',
    '每步有明确完成判据，可单独验证，失败能回滚。'),

  card('memory', 'app', '记忆', 'Memory',
    '把跨会话的关键信息存下来，下次任务开始时再读回上下文。',
    '像医生的病历：每次复诊先翻记录，而不是重新问一遍。',
    '长期记忆最大的工程难点是什么？',
    '写入什么、何时读回、如何避免过期或冲突信息污染上下文。'),

  card('context-compression', 'base', '上下文压缩', 'Context Compression',
    '对话太长时把旧内容压成摘要，腾出窗口给新内容。',
    '像旅行前把大箱子换成收纳袋：东西还在，体积小了。',
    '压缩最容易丢的是什么？',
    '精确细节（路径、数字、错误原文），它们往往正是后续要用的。'),

  card('eval-harness', 'train', '评测框架', 'Eval Harness',
    '用可复现的用例集与打分器，持续衡量模型/产品改动的效果。',
    '像体检套餐：同一套指标反复测，才能看出变化是变好还是噪音。',
    '为什么评测要固定随机种子与用例集？',
    '否则分数波动无法区分“真实提升”与“采样噪声”。'),

  card('data-quality', 'train', '数据质量', 'Data Quality',
    '训练数据去重、清洗、配比，往往比堆更多数据更有效。',
    '像做饭：食材新鲜比量大更重要，坏食材会毁掉整锅。',
    '重复数据对训练的主要危害是什么？',
    '模型会过度记忆重复样本，浪费算力，并放大其中的偏差与错误。'),

  card('multimodal', 'arch', '多模态', 'Multimodal',
    '把图像/音频等编码成 token 序列，与文本一起送进同一个模型。',
    '像把不同语言的文件先翻译成同一种“内部语言”，再统一处理。',
    '视觉编码器输出的 patch 通常怎么进入语言模型？',
    '被投影成与文本 token 同维度的向量，拼接进上下文序列。'),

  card('diffusion', 'arch', '扩散模型（图像）', 'Diffusion',
    '从噪声开始，逐步去噪，生成图像；文本模型则是一次一个 token。',
    '像冲洗照片：先是一片模糊，再一点点显影出细节。',
    '扩散模型与自回归模型最核心的生成方式差别是？',
    '扩散并行去噪整张图，自回归逐 token 串行生成。'),
];

/** Deterministic card for a given day: same card for everyone on the same UTC day. */
export function cardForDay(cards = CARDS, now = Date.now(), offset = 0) {
  const list = Array.isArray(cards) ? cards : CARDS;
  if (list.length === 0) return null;
  const dayIndex = Math.floor(now / DAY);
  const index = (((dayIndex + offset) % list.length) + list.length) % list.length;
  return list[index];
}

/** Pick a card by id or topic id; unknown values fall back to null. */
export function pickCard(cards = CARDS, topicOrId = '') {
  const list = Array.isArray(cards) ? cards : CARDS;
  const needle = String(topicOrId || '').trim().toLowerCase();
  if (!needle) return null;
  return (
    list.find((item) => item.id === needle) ||
    list.find((item) => item.topic === needle) ||
    list.find((item) => item.title.zh.includes(topicOrId) || item.title.en.toLowerCase().includes(needle)) ||
    null
  );
}

export function randomCard(cards = CARDS, exceptId = '', random = Math.random) {
  const list = Array.isArray(cards) ? cards : CARDS;
  if (list.length === 0) return null;
  if (list.length === 1) return list[0];
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const card = list[Math.min(list.length - 1, Math.floor(random() * list.length))];
    if (card && card.id !== exceptId) return card;
  }
  return list.find((item) => item.id !== exceptId) || list[0];
}

export function topicName(topicId, locale = 'zh') {
  const topic = TOPICS.find((item) => item.id === topicId);
  if (!topic) return topicId;
  return locale.startsWith('zh') ? topic.zh : topic.en;
}

/** Render a card as three short lines. */
export function cardText(card, { showAnswer = false } = {}) {
  if (!card) return '';
  const lines = [
    `📖 ${card.title.zh} · ${topicName(card.topic, 'zh')}`,
    `   ${card.one}`,
    `   像：${card.analogy}`,
    `   自查：${card.q}`,
  ];
  if (showAnswer) lines.push(`   答案：${card.a}`);
  return lines.join('\n');
}
