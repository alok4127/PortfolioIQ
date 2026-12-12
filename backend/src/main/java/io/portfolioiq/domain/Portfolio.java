package io.portfolioiq.domain;
import jakarta.persistence.*;
@Entity @Table(name="portfolio") public class Portfolio {
 @Id @GeneratedValue(strategy=GenerationType.IDENTITY) public Long id;
 @Column(name="owner_id") public Long ownerId;
 public String name,currency,benchmark;
 protected Portfolio(){}
 public Portfolio(long owner,String name,String currency,String benchmark){this.ownerId=owner;this.name=name;this.currency=currency;this.benchmark=benchmark;}
}
