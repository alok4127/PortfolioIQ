package io.portfolioiq.marketdata;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.SortedMap;
interface DailyProvider {SortedMap<LocalDate,BigDecimal> load(String symbol)throws Exception;}
