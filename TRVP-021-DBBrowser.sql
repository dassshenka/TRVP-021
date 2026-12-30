SELECT c.id, c.name AS Курьер, d.name AS Район,
       o.id AS Номер, o.description AS Заказ,
       o.address AS Адрес, o.slots AS Ячейки,
       SUM(IFNULL(o.slots, 0)) OVER (PARTITION BY c.id) AS Занято
FROM couriers AS c
JOIN districts AS d ON d.id = c.districtId
LEFT JOIN orders AS o ON o.courierId = c.id
ORDER BY o.id IS NULL DESC, o.id DESC;
