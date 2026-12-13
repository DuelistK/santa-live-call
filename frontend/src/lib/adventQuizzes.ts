// 12월 1일~25일 어드벤트 선물 상자 전용 크리스마스 미니 퀴즈 (런타임 원가 0원)

export interface AdventQuiz {
  question: string;
  options: [string, string];
  answerIndex: 0 | 1;
  cheer: string;
}

export const ADVENT_QUIZZES: Record<number, AdventQuiz> = {
  1: { question: "산타할아버지는 어디에 살고 계실까요?", options: ["북극 산타 마을", "따뜻한 사막"], answerIndex: 0, cheer: "정답! 눈이 소복이 내리는 북극 마을이에요!" },
  2: { question: "겨울에 북극 요정들이 가장 좋아하는 따뜻한 음료는?", options: ["달콤한 코코아", "얼음 냉수"], answerIndex: 0, cheer: "정답! 마시멜로가 동동 뜬 코코아를 좋아한대요!" },
  3: { question: "루돌프가 비행 전에 꼭 먹는 아삭아삭 간식은?", options: ["주황색 당근", "매운 고추"], answerIndex: 0, cheer: "정답! 당근을 먹으면 코가 더 반짝인대요!" },
  4: { question: "산타 썰매가 날아올 때 들리는 반짝이는 소리는?", options: ["딸랑딸랑 방울 소리", "빵빵 자동차 경적"], answerIndex: 0, cheer: "정답! 착한 어린이 귀에만 더 잘 들린대요!" },
  5: { question: "산타할아버지가 착한 일을 적어두는 비밀 노트는?", options: ["북극 마법 수첩", "텔레비전 리모컨"], answerIndex: 0, cheer: "정답! 우리 친구 이름도 반짝반짝 적혀 있어요!" },
  6: { question: "북극 밤하늘에 커튼처럼 펼쳐지는 알록달록 빛은?", options: ["신비한 오로라", "초록 신호등"], answerIndex: 0, cheer: "정답! 요정들이 오로라 아래서 노래해요!" },
  7: { question: "산타할아버지의 풍성한 수염은 무슨 색일까요?", options: ["눈처럼 하얀색", "바다처럼 파란색"], answerIndex: 0, cheer: "정답! 솜사탕처럼 포근한 하얀 수염이에요!" },
  8: { question: "크리스마스에 가장 인기 있는 사람 모양 과자는?", options: ["진저브레드 쿠키", "김밥 한 줄"], answerIndex: 0, cheer: "정답! 계피 향기 솔솔 나는 귀여운 쿠키예요!" },
  9: { question: "잠들기 전에 이를 깨끗이 닦는 소리는?", options: ["치카치카 쓱싹", "쿨쿨 드르렁"], answerIndex: 0, cheer: "정답! 깨끗이 닦으면 산타 별 도장이 반짝!" },
  10: { question: "눈사람의 귀여운 코로 가장 많이 쓰이는 채소는?", options: ["뾰족한 당근", "동그란 수박"], answerIndex: 0, cheer: "정답! 눈사람과 루돌프는 당근 친구래요!" },
  11: { question: "산타할아버지가 크리스마스 밤에 선물을 두는 곳은?", options: ["트리 아래 양말", "냉장고 안"], answerIndex: 0, cheer: "정답! 커다란 양말을 걸어두면 딱 좋아요!" },
  12: { question: "산타할아버지가 항상 입으시는 옷 색깔은?", options: ["따뜻한 빨간색", "깜깜한 검정색"], answerIndex: 0, cheer: "정답! 흰 털이 달린 멋진 빨간 코트예요!" },
  13: { question: "루돌프의 코는 어떤 색으로 반짝일까요?", options: ["반짝반짝 빨간색", "투명한 색"], answerIndex: 0, cheer: "정답! 안개 낀 밤하늘을 환하게 비춰줘요!" },
  14: { question: "북극에 따뜻한 눈을 내리게 하는 마법의 말은?", options: ["고마워요·사랑해요", "흥, 싫어!"], answerIndex: 0, cheer: "정답! 다정한 말 한마디가 최고의 마법이에요!" },
  15: { question: "산타할아버지께 소원을 전하는 가장 멋진 방법은?", options: ["정성껏 편지 쓰기", "몰래 숨기기"], answerIndex: 0, cheer: "정답! 산타 편지 탭에서 바로 보낼 수 있어요!" },
  16: { question: "산타할아버지가 선물을 두고 가시려면 밤에 어떻게 해야 할까요?", options: ["일찍 코오 자기", "밤새 깨어 있기"], answerIndex: 0, cheer: "정답! 포근하게 잠들어야 썰매가 착륙한대요!" },
  17: { question: "크리스마스에 다 같이 부르는 신나는 노래를 뭐라고 할까요?", options: ["캐럴 송", "자장가"], answerIndex: 0, cheer: "정답! 징글벨~ 징글벨~ 신나는 캐럴이에요!" },
  18: { question: "산타할아버지가 기쁠 때 크게 웃으시는 소리는?", options: ["호호호!", "야옹야옹!"], answerIndex: 0, cheer: "정답! 인자한 호호호 웃음소리예요!" },
  19: { question: "북극 공방에서 산타할아버지를 돕는 친구들은?", options: ["초록 모자 요정들", "바다 속 상어들"], answerIndex: 0, cheer: "정답! 부지런한 요정들이 선물을 포장해요!" },
  20: { question: "산타할아버지가 수많은 선물을 담아 다니는 것은?", options: ["마법 빨간 자루", "작은 필통"], answerIndex: 0, cheer: "정답! 아무리 넣어도 끝없는 마법 자루래요!" },
  21: { question: "12월 21일쯤 밤이 가장 긴 날을 무엇이라고 할까요?", options: ["동짓날", "어린이날"], answerIndex: 0, cheer: "정답! 따뜻한 팥죽 먹는 동짓날이에요!" },
  22: { question: "산타 썰매 맨 앞에서 길을 밝혀주는 대장 순록은?", options: ["루돌프", "티라노"], answerIndex: 0, cheer: "정답! 용감한 대장 루돌프예요!" },
  23: { question: "크리스마스 바로 전날인 12월 24일을 뭐라고 할까요?", options: ["크리스마스 이브", "만우절"], answerIndex: 0, cheer: "정답! 두근두근 크리스마스 이브예요!" },
  24: { question: "오늘 밤 산타 썰매가 어디 있는지 볼 수 있는 곳은?", options: ["산타 추적 탭", "시계 뒤쪽"], answerIndex: 0, cheer: "정답! 추적 탭에서 썰매 레이더를 확인해 봐요!" },
  25: { question: "12월 25일 오늘, 서로에게 건네는 행복한 인사는?", options: ["메리 크리스마스!", "안녕히 주무세요"], answerIndex: 0, cheer: "메리 크리스마스! 행복한 성탄절 보내렴!" },
};
