package io.portfolioiq.api;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
@Component class DailySnapshot {
 final org.springframework.jdbc.core.JdbcTemplate db;
 final io.portfolioiq.infrastructure.PrivateRecords records; final PortfolioApi api;final TransactionTemplate tx;DailySnapshot(io.portfolioiq.infrastructure.PrivateRecords records, PortfolioApi api,TransactionTemplate tx,org.springframework.jdbc.core.JdbcTemplate db){this.records=records;this.api=api;this.tx=tx;this.db=db;}
 @Scheduled(cron="0 30 23 * * *",zone="UTC") public void capture(){
  for(var id:db.queryForList("select id from portfolio where owner_id is not null",Long.class))tx.executeWithoutResult(s->{var p=db.queryForMap("select * from portfolio where id=? for update",id);try{api.storeSnapshot(id,records.portfolio(p));}catch(ResponseStatusException empty){/* No complete valuation yet. */}catch(Exception e){throw new IllegalStateException(e);}});
 }
}

