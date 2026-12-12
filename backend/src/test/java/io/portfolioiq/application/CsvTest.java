package io.portfolioiq.application;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
class CsvTest {
 @Test void readsQuotesAndBom(){var r=CsvTable.parse("\uFEFFsymbol,description\r\nARC,\"One, two\"\" three\"\r\n");assertEquals("One, two\" three",r.get(1).get(1));}
 @Test void rejectsBadHeadersAndQuotes(){assertThrows(IllegalArgumentException.class,()->CsvTable.parse("x,x\n1,2"));assertThrows(IllegalArgumentException.class,()->CsvTable.parse("x\n\"a"));}
}