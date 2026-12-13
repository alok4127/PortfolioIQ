package io.portfolioiq;

import java.nio.file.Path;
import java.sql.DriverManager;
import java.sql.SQLException;
import org.h2.store.fs.FilePath;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import static org.junit.jupiter.api.Assertions.*;

class WorkspacePathTest {
    @Test void reopensLegacyDataAndKeepsExclusiveLock(@TempDir Path folder) throws Exception {
        FilePath.register(new WorkspacePath());
        String path = folder.resolve("legacy").toString().replace('\\','/');
        String legacy = "jdbc:h2:file:" + path;
        try (var db = DriverManager.getConnection(legacy)) {
            db.createStatement().execute("create table records as select 42 as n");
        }
        try (var db = DriverManager.getConnection("jdbc:h2:workspace:" + path)) {
            try (var result = db.createStatement().executeQuery("select n from records")) {
                assertTrue(result.next());
                assertEquals(42, result.getInt(1));
            }
            assertEquals(1, db.createStatement().executeUpdate("insert into records values(43)"));
            assertEquals(90020, assertThrows(SQLException.class, () -> {
                try (var ignored = DriverManager.getConnection(legacy)) { fail("Concurrent writer opened"); }
            }).getErrorCode());
        }
    }
}
