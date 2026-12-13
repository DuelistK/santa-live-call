// 사전 녹음 산타 영상 메시지 카탈로그 (무료 10초 맛보기 1종 + 30분 이상 이용권 구매자 전용 육아 치트키 6종, 런타임 원가 0원)

export interface SantaVoiceClip {
  id: string;
  emoji: string;
  title: string;
  shortLabel: string;
  situation: string;
  badge: string;
  audioSrc: string;
  transcript: string;
  /** true면 비로그인·미구매 방문자도 무료로 재생 가능 */
  free: boolean;
  /** 말하기 루프 시작 시 추천 구간 인덱스 (클립마다 다른 표정으로 시작) */
  cueOffset: number;
}

export const FREE_PREVIEW_CLIP: SantaVoiceClip = {
  id: "preview-greeting",
  emoji: "🎅",
  title: "산타할아버지 10초 맛보기 인사",
  shortLabel: "10초 맛보기",
  situation: "통화 전 산타 목소리와 영상을 미리 만나보세요",
  badge: "무료 체험",
  audioSrc: "/audio/santa-clips/preview-greeting.mp3",
  transcript:
    "호호호, 안녕. 북극 산타 마을에서 산타할아버지가 먼저 인사하러 왔단다. 올해 착하게 지낸 이야기를 들려주면, 우리 곧 영상통화로 만나서 재미있게 이야기 나누자꾸나.",
  free: true,
  cueOffset: 0,
};

export const PARENTING_CHEAT_CLIPS: SantaVoiceClip[] = [
  {
    id: "brush-teeth",
    emoji: "🪥",
    title: "치카치카 양치할 시간",
    shortLabel: "양치하기",
    situation: "양치하기 싫어할 때",
    badge: "생활 습관",
    audioSrc: "/audio/santa-clips/brush-teeth.mp3",
    transcript:
      "어허, 요정 친구들이 알려줬는데 지금 치카치카 양치할 시간이구나. 앞니도 쓱싹, 어금니도 쓱싹 깨끗이 닦으면 할아버지가 마법 수첩에 반짝이는 별 도장을 찍어줄게.",
    free: false,
    cueOffset: 1,
  },
  {
    id: "bedtime",
    emoji: "🌙",
    title: "포근하게 코오 잘 시간",
    shortLabel: "일찍 자기",
    situation: "밤에 잠들기 싫어할 때",
    badge: "취침 루틴",
    audioSrc: "/audio/santa-clips/bedtime.mp3",
    transcript:
      "호호호, 벌써 밤하늘에 별이 반짝이는 시간이구나. 지금 이불 속에 쏙 들어가서 코오 자면, 산타할아버지가 꿈속으로 선물을 보러 갈 수 있단다. 착하지, 잘 자거라.",
    free: false,
    cueOffset: 2,
  },
  {
    id: "eat-meal",
    emoji: "🍚",
    title: "골고루 냠냠 밥 먹을 시간",
    shortLabel: "밥 잘 먹기",
    situation: "편식하거나 밥 안 먹을 때",
    badge: "식사 습관",
    audioSrc: "/audio/santa-clips/eat-meal.mp3",
    transcript:
      "허허, 우리 친구 오늘 맛있는 밥 먹을 시간이구나. 골고루 냠냠 잘 먹어야 쑥쑥 크고 루돌프처럼 튼튼해지지. 지금 한 숟가락 크게 먹는 모습, 할아버지가 지켜보고 있을게.",
    free: false,
    cueOffset: 0,
  },
  {
    id: "cleanup",
    emoji: "🧸",
    title: "장난감 친구 제자리 정리",
    shortLabel: "장난감 정리",
    situation: "어지른 방 정리 안 할 때",
    badge: "정리 정돈",
    audioSrc: "/audio/santa-clips/cleanup.mp3",
    transcript:
      "어디 보자, 방에 장난감 친구들이 제자리를 찾고 있구나. 산타할아버지가 크리스마스에 선물을 놓으려면 방이 깨끗해야 한단다. 지금부터 씩씩하게 정리해 볼까?",
    free: false,
    cueOffset: 1,
  },
  {
    id: "kindness",
    emoji: "💛",
    title: "서로 양보하고 사이좋게",
    shortLabel: "사이좋게",
    situation: "형제·친구와 다툴 때",
    badge: "마음 다독임",
    audioSrc: "/audio/santa-clips/kindness.mp3",
    transcript:
      "우리 착한 어린이, 잠깐 숨을 크게 쉬어볼까. 서로 양보하고 다정하게 말하면 마음도 따뜻해지고 산타할아버지가 제일 크게 칭찬해 준단다. 먼저 웃으면서 다정하게 말해 보자꾸나.",
    free: false,
    cueOffset: 2,
  },
  {
    id: "big-praise",
    emoji: "⭐",
    title: "북극 요정들의 폭풍 칭찬",
    shortLabel: "폭풍 칭찬",
    situation: "약속 잘 지켰을 때 바로 칭찬",
    badge: "즉시 보상",
    audioSrc: "/audio/santa-clips/big-praise.mp3",
    transcript:
      "호호호, 정말 대단하구나. 방금 너무너무 잘했다고 북극 요정들이 박수를 치며 알려줬단다. 우리 멋진 친구, 산타할아버지가 정말 자랑스럽구나. 최고야!",
    free: false,
    cueOffset: 0,
  },
];
