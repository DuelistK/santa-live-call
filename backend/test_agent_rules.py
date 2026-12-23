# 산타 통화의 종료 판단·메아리 구분·날짜 안내·안전 규칙을 예문으로 확인하는 테스트 (python -m unittest test_agent_rules)
import asyncio
import time
import unittest
from datetime import datetime
from unittest import mock

import agent
from agent import (
    KST,
    HangupPlanner,
    SantaClausAgent,
    SecretSantaNote,
    build_santa_system_prompt,
    is_child_farewell,
    is_santa_closing,
)


def make_agent() -> SantaClausAgent:
    return SantaClausAgent(note=SecretSantaNote(childName="서연"), room=mock.Mock())


class ChildFarewellTest(unittest.TestCase):
    def test_real_farewells(self) -> None:
        for text in ("안녕히 계세요", "산타할아버지 안녕히 계세요", "안녕히 계세요 산타할아버지", "다음에 또 만나요",
                     "이제 끊을게요", "전화 끊어주세요", "빠이빠이", "할아버지 잘 가요"):
            self.assertTrue(is_child_farewell(text), text)

    def test_ordinary_talk_is_not_farewell(self) -> None:
        for text in ("친구랑 다음에 만나기로 했어요", "엄마가 전화 먼저 끊었어요", "안녕하세요 산타할아버지", "메리 크리스마스",
                     "우리 또 만나요?", "안녕히 계세요라고 인사했어요"):
            self.assertFalse(is_child_farewell(text), text)

    def test_greetings_are_not_santa_closing(self) -> None:
        for text in ("호호호, 우리 서연 어린이 안녕, 메리 크리스마스. 북극에서 산타할아버지가 전화했단다.",
                     "메리 크리스마스, 서연아. 오늘 밤 또 만나게 되어 반갑구나.", "다음에 또 만나자고 약속했었지?"):
            self.assertFalse(is_santa_closing(text), text)


class HangupPlannerTest(unittest.TestCase):
    """(화자, 말) 순서대로 넣고, 대기 시간을 줄여 통화가 끝났는지와 이유를 확인한다"""

    def play(self, turns: list[tuple[str, str]], wrapup: bool = False) -> list[str]:
        sent: list[str] = []

        async def run() -> None:
            async def send(reason: str) -> None:
                sent.append(reason)

            planner = HangupPlanner(send)
            real_sleep = asyncio.sleep
            # 1.4초→0.014초, 6초→0.06초, 15초→0.15초
            with mock.patch.object(agent.asyncio, "sleep", lambda sec: real_sleep(sec / 100)):
                if wrapup:
                    planner.start_wrapup("silence_wrapup", timeout_sec=15.0)
                count = 0
                for speaker, text in turns:
                    if speaker == "child":
                        count += 1
                        planner.on_child_text(text)
                    else:
                        planner.on_santa_text(text, count)
                await real_sleep(0.3)

        asyncio.run(run())
        return sent

    def test_christmas_greeting_keeps_call(self) -> None:
        self.assertEqual(self.play([("child", "메리 크리스마스"), ("santa", "메리 크리스마스, 서연아. 안녕, 반갑구나.")]), [])

    def test_farewell_ends_once(self) -> None:
        turns = [("child", "안녕히 계세요"), ("child", "안녕히 계세요"), ("santa", "그래, 다음에 또 만나자꾸나. 메리 크리스마스.")]
        self.assertEqual(self.play(turns), ["farewell_completed"])

    def test_farewell_without_santa_reply_times_out(self) -> None:
        self.assertEqual(self.play([("child", "안녕히 계세요")]), ["farewell_timeout"])

    def test_santa_continuing_cancels_farewell(self) -> None:
        self.assertEqual(self.play([("child", "친구랑 또 만나요"), ("santa", "친구와 만나는구나. 무엇을 하고 놀 거니?")]), [])

    def test_child_can_continue_after_santa_closing(self) -> None:
        closing = [("child", "네"), ("santa", "약속 꼭 지키고 다음에 또 만나자꾸나.")]
        self.assertEqual(self.play(closing), ["santa_closing"])
        self.assertEqual(self.play(closing + [("child", "잠깐만요 할 말 있어요")]), [])

    def test_wrapup_is_not_cancelled_by_child(self) -> None:
        self.assertEqual(self.play([("child", "더 얘기하고 싶어요")], wrapup=True), ["silence_wrapup"])
        self.assertEqual(self.play([("santa", "다음에 또 만나자. 메리 크리스마스.")], wrapup=True), ["silence_wrapup"])


class SelfEchoTest(unittest.TestCase):
    QUESTION = "티니핑 인형을 받고 싶니?"
    ANSWER = "티니핑 인형 받고 싶어요"

    def heard(self, child_start: float, santa_start: float, santa_end: float, speaking: bool = False) -> bool:
        """시각은 지금부터 몇 초 전인지로 적는다"""
        santa = make_agent()
        now = time.monotonic()
        santa.record_santa_utterance(self.QUESTION)
        santa.child_speech_started_at = now - child_start
        santa.santa_speech_started_at = now - santa_start
        santa.santa_speech_ended_at = now - santa_end
        santa.santa_speaking = speaking
        return santa.is_self_echo(self.ANSWER)

    def test_answer_after_santa_finished_is_kept(self) -> None:
        self.assertFalse(self.heard(child_start=2, santa_start=6, santa_end=3))

    def test_answer_is_kept_when_santa_already_started_next_line(self) -> None:
        self.assertFalse(self.heard(child_start=2, santa_start=0.2, santa_end=3, speaking=True))

    def test_sound_during_santa_speech_is_echo(self) -> None:
        self.assertTrue(self.heard(child_start=4, santa_start=6, santa_end=3))
        self.assertTrue(self.heard(child_start=2, santa_start=3, santa_end=10, speaking=True))


class PromptTest(unittest.TestCase):
    def prompt(self, month: int, day: int) -> str:
        return build_santa_system_prompt(SecretSantaNote(childName="서연"), datetime(2026, month, day, 19, tzinfo=KST))

    def test_season(self) -> None:
        self.assertIn("크리스마스까지 2일", self.prompt(12, 23))
        self.assertIn("크리스마스 이브", self.prompt(12, 24))
        self.assertIn("크리스마스 당일", self.prompt(12, 25))
        after = self.prompt(12, 26)
        self.assertIn("이미 지났습니다", after)
        self.assertIn("새해 복 많이 받으렴.", after)
        self.assertNotIn("크리스마스에 무슨 선물", after)

    def test_safety_rules(self) -> None:
        text = self.prompt(12, 24)
        for rule in ("약속하지 마세요", "믿을 수 있는 어른", "집 주소"):
            self.assertIn(rule, text)


if __name__ == "__main__":
    unittest.main()
