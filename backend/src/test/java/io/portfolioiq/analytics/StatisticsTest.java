package io.portfolioiq.analytics;

import static org.junit.jupiter.api.Assertions.*;

import java.math.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class StatisticsTest {
  @Test
  void valueAndAllocation() {
    assertEquals(
        0,
        Analytics.value(new BigDecimal("2.5"), new BigDecimal("100"), new BigDecimal("83"))
            .compareTo(new BigDecimal("20750")));
  }

  @Test
  void knownReturns() {
    var p =
        List.of(
            new Statistics.Point("a", 100, 100, 0, 0),
            new Statistics.Point("b", 110, 105, 0, .1),
            new Statistics.Point("c", 99, 105, -.1, -.1));
    var s = Statistics.summarize(p);
    assertEquals(-.01, s.periodReturn(), 1e-12);
    assertEquals(.05, s.benchmarkReturn(), 1e-12);
    assertEquals(-.06, s.excess(), 1e-12);
    assertEquals(-.1, s.drawdown(), 1e-12);
    assertEquals(Math.sqrt(.02 * 252), s.volatility(), 1e-10);
    assertNull(s.beta());
  }

  @Test
  void betaAndCorrelation() {
    List<Statistics.Point> p = new ArrayList<>();
    double x = 100, y = 100;
    for (int i = 0; i < 26; i++) {
      double r = i % 2 == 0 ? .01 : -.005;
      x *= 1 + 2 * r;
      y *= 1 + r;
      p.add(new Statistics.Point("" + i, x, y, 0, 0));
    }
    var m = Statistics.summarize(p);
    assertEquals(2, m.beta(), 1e-9);
    assertEquals(1, m.correlation(), 1e-9);
  }

  @Test
  void constantBenchmarkDoesNotProduceSpuriousBetaOrCorrelation() {
    List<Statistics.Point> prices = new ArrayList<>();
    for (int day = 0; day <= 20; day++) {
      prices.add(new Statistics.Point(Integer.toString(day), 100 + day, 100, 0, 0));
    }
    var summary = Statistics.summarize(prices);
    assertEquals(20, summary.observations());
    assertEquals(0.2, summary.periodReturn(), 1e-12);
    assertNull(summary.beta());
    assertNull(summary.correlation());
  }
}
